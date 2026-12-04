"""Rules the assistant cannot break, whatever the model returns."""
import copy
from unittest.mock import patch

from main import enforce_board_rules
from test_ai import _chat, _current


def _ask(client, headers, board, update, message="do it"):
    with patch("main.structured_chat", return_value={"response": "done", "board_update": update}):
        return _chat(client, headers, board, message).json()


def test_deleted_cards_are_moved_to_done_instead(client, admin_headers, board):
    update = _current(client, admin_headers, board)
    del update["cards"]["card-1"]
    for column in update["columns"]:
        column["cardIds"] = [cid for cid in column["cardIds"] if cid != "card-1"]

    body = _ask(client, admin_headers, board, update, "card-1을 삭제해 줘")
    done = next(c for c in body["board_update"]["columns"] if c["id"] == "col-done")
    assert done["cardIds"] == ["card-7", "card-8", "card-1"]
    assert body["board_update"]["cards"]["card-1"]["title"] == "분기별 로드맵 주제 정리"
    assert body["notices"] == ['카드는 AI 채팅으로 삭제할 수 없어 "분기별 로드맵 주제 정리" 카드를 "Done" 컬럼에 옮겼습니다.']
    saved = client.get(f"/api/boards/{board}", headers=admin_headers).json()["data"]
    assert "card-1" in saved["cards"]


def test_wiping_every_card_restores_them_all(client, admin_headers, board):
    update = _current(client, admin_headers, board)
    update["cards"] = {}
    body = _ask(client, admin_headers, board, update)
    assert len(body["board_update"]["cards"]) == 8
    assert len(body["notices"]) == 8
    done = next(c for c in body["board_update"]["columns"] if c["id"] == "col-done")
    assert len(done["cardIds"]) == 8


def test_adding_or_removing_columns_is_refused(client, admin_headers, board):
    added = _current(client, admin_headers, board)
    added["columns"].append({"id": "col-new", "title": "Extra", "cardIds": []})
    body = _ask(client, admin_headers, board, added)
    assert body["board_update"] is None and body["version"] == 1
    assert "컬럼은 AI 채팅으로 추가하거나 삭제할 수 없" in body["notices"][0]

    removed = _current(client, admin_headers, board)
    removed["columns"] = removed["columns"][:-1]
    assert _ask(client, admin_headers, board, removed)["board_update"] is None
    assert client.get(f"/api/boards/{board}", headers=admin_headers).json()["version"] == 1


def test_renaming_and_moving_are_allowed(client, admin_headers, board):
    update = _current(client, admin_headers, board)
    update["columns"][1]["title"] = "Next up"
    update["columns"][0]["cardIds"].remove("card-1")
    update["columns"][3]["cardIds"].append("card-1")
    body = _ask(client, admin_headers, board, update)
    assert body["notices"] == []
    assert body["version"] == 2
    assert [c["title"] for c in body["board_update"]["columns"]][1] == "Next up"
    assert body["board_update"]["columns"][3]["cardIds"][-1] == "card-1"


def test_an_answer_that_changes_nothing_does_not_save(client, admin_headers, board):
    body = _ask(client, admin_headers, board, _current(client, admin_headers, board))
    assert body["board_update"] is None
    assert body["version"] == 1 and body["notices"] == []


def test_guard_compares_against_an_unnormalized_stored_board():
    """Rows saved before card fields existed must not look 'changed' just because defaults were filled in."""
    previous = {
        "columns": [{"id": "a", "title": "A", "cardIds": ["x"]}],
        "cards": {"x": {"id": "x", "title": "X", "details": ""}},
    }
    proposed = {
        "columns": [{"id": "a", "title": "A", "cardIds": ["x"]}],
        "cards": {"x": {"id": "x", "title": "X", "details": "", "dueDate": None, "priority": None,
                        "labels": [], "assignee": None}},
    }
    assert enforce_board_rules(copy.deepcopy(previous), proposed, ["user"]) == (None, [])


def test_guard_handles_invalid_stored_rows():
    previous = {
        "columns": [{"id": "a", "title": "A", "cardIds": ["x"]}],
        "cards": {"x": {"id": "x", "title": "", "details": ""}},  # an empty title cannot be normalized
    }
    proposed = {
        "columns": [{"id": "a", "title": "A", "cardIds": ["x"]}],
        "cards": {"x": {"id": "x", "title": "Fixed", "details": ""}},
    }
    board, notices = enforce_board_rules(previous, proposed, ["user"])
    assert board == proposed and notices == []


def test_assignees_must_be_board_members(client, admin_headers, register, board):
    register("alice")  # exists, but is not a member of this board
    update = _current(client, admin_headers, board)
    update["cards"]["card-1"]["assignee"] = "alice"
    update["cards"]["card-2"]["assignee"] = "USER"  # the member, in other case
    update["cards"]["card-3"]["title"] = "renamed"
    body = _ask(client, admin_headers, board, update, "card-1은 alice에게 맡겨 줘")
    cards = body["board_update"]["cards"]
    assert cards["card-1"]["assignee"] is None
    assert cards["card-2"]["assignee"] == "user"
    assert cards["card-3"]["title"] == "renamed"  # the rest of the update still applies
    assert body["notices"] == ['"alice"님은 이 보드의 멤버가 아니라서 "분기별 로드맵 주제 정리" 카드의 담당자로 지정하지 않았습니다.']


def test_a_former_members_assignment_is_kept():
    """Someone who left the board stays on their cards until a person changes it."""
    previous = {
        "columns": [{"id": "a", "title": "A", "cardIds": ["x"]}],
        "cards": {"x": {"id": "x", "title": "X", "details": "", "assignee": "gone"}},
    }
    proposed = copy.deepcopy(previous)
    proposed["cards"]["x"]["title"] = "X2"
    board, notices = enforce_board_rules(previous, proposed, ["user"])
    assert board["cards"]["x"]["assignee"] == "gone" and notices == []
