import os
import tempfile

os.environ["DATABASE_PATH"] = tempfile.mktemp(suffix=".db")
# Never touch the real ~/.kanvas-studio during tests.
os.environ["AI_SETTINGS_PATH"] = os.path.join(tempfile.mkdtemp(), "config", "ai-settings.json")

import pytest
from fastapi.testclient import TestClient

import security

# Cheap hashing keeps the suite fast; production uses the strong default.
security.SCRYPT_PARAMS["n"] = 2**4

import database as db  # noqa: E402
import main  # noqa: E402
from main import app  # noqa: E402

# A known board for tests that read or change cards (the seeded guide cards are content, not fixtures).
EIGHT_CARDS = {
    "columns": [
        {"id": "col-backlog", "title": "Backlog", "cardIds": ["card-1", "card-2"]},
        {"id": "col-todo", "title": "To-do", "cardIds": ["card-3"]},
        {"id": "col-progress", "title": "In progress", "cardIds": ["card-4", "card-5", "card-6"]},
        {"id": "col-done", "title": "Done", "cardIds": ["card-7", "card-8"]},
    ],
    "cards": {
        "card-1": {"id": "card-1", "title": "분기별 로드맵 주제 정리", "details": "영향과 지표를 포함해 이번 분기 핵심 주제를 초안으로 작성합니다."},
        "card-2": {"id": "card-2", "title": "고객 의견 모으기", "details": "고객 문의 태그, 영업 메모, 이탈 피드백을 검토합니다."},
        "card-3": {"id": "card-3", "title": "분석 화면 프로토타입", "details": "대시보드 초기 레이아웃과 주요 드릴다운을 스케치합니다."},
        "card-4": {"id": "card-4", "title": "상태 표현 통일", "details": "보드 전반의 컬럼 이름과 문구 톤을 맞춥니다."},
        "card-5": {"id": "card-5", "title": "카드 레이아웃 설계", "details": "빽빽한 목록도 한눈에 읽히도록 위계와 간격을 정합니다."},
        "card-6": {"id": "card-6", "title": "마이크로 인터랙션 QA", "details": "호버, 포커스, 로딩 상태를 점검합니다."},
        "card-7": {"id": "card-7", "title": "마케팅 페이지 출시", "details": "최종 카피 승인과 에셋 전달을 마쳤습니다."},
        "card-8": {"id": "card-8", "title": "온보딩 스프린트 마무리", "details": "릴리스 노트를 정리해 내부에 공유합니다."},
    },
}


@pytest.fixture(autouse=True)
def setup_database():
    """Fresh database (and AI rate limit) for every test"""
    db.init_database()
    main._ai_requests.clear()
    yield
    if os.path.exists(os.environ["DATABASE_PATH"]):
        os.remove(os.environ["DATABASE_PATH"])
    if os.path.exists(os.environ["AI_SETTINGS_PATH"]):
        os.remove(os.environ["AI_SETTINGS_PATH"])


@pytest.fixture
def client():
    return TestClient(app)


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def register(client):
    """Register a user and return their auth headers."""

    def _register(username: str, password: str = "password123") -> dict:
        response = client.post("/api/auth/register", json={"username": username, "password": password})
        assert response.status_code == 201, response.text
        return bearer(response.json()["token"])

    return _register


@pytest.fixture
def admin_headers(client):
    """Auth headers for the seeded demo admin (user / password)."""
    response = client.post("/api/auth/login", json={"username": "user", "password": "password"})
    assert response.status_code == 200, response.text
    return bearer(response.json()["token"])


@pytest.fixture
def first_board(client):
    """Return the id of the first board the given headers can see."""

    def _first_board(headers: dict) -> int:
        return client.get("/api/boards", headers=headers).json()[0]["id"]

    return _first_board


@pytest.fixture
def board(admin_headers, first_board):
    """The demo admin's board holding EIGHT_CARDS, still at version 1."""
    board_id = first_board(admin_headers)
    with db.connect() as conn:
        conn.execute("UPDATE boards SET board_data = ? WHERE id = ?", (db.dump_board(EIGHT_CARDS), board_id))
    return board_id
