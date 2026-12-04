import { StrictMode } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { AISettingsDialog } from "@/components/AISettingsDialog";
import {
  getAISettings,
  resetAISettings,
  saveAISettings,
  testAISettings,
  type AIProviderInfo,
  type AISettings,
} from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getAISettings: vi.fn(),
  saveAISettings: vi.fn(),
  resetAISettings: vi.fn(),
  testAISettings: vi.fn(),
}));

const providers: AIProviderInfo[] = [
  { id: "openrouter", label: "OpenRouter", needs_key: true, needs_url: false, default_model: "openai/gpt-oss-120b", base_url: "https://openrouter.ai/api/v1" },
  { id: "openai", label: "OpenAI", needs_key: true, needs_url: false, default_model: "gpt-4o-mini", base_url: "https://api.openai.com/v1" },
  { id: "ollama", label: "Ollama (이 컴퓨터)", needs_key: false, needs_url: true, default_model: "llama3.1", base_url: "http://host.docker.internal:11434/v1" },
  { id: "custom", label: "OpenAI 호환 주소", needs_key: false, needs_url: true, default_model: "", base_url: "" },
];

const adminView = (overrides: Partial<AISettings> = {}): AISettings => ({
  source: "file", provider: "openrouter", model: "openai/gpt-oss-120b", can_edit: true, error: null,
  base_url: "", has_key: true, key_hint: "…1234", providers, ...overrides,
});

const onChanged = vi.fn();
const onClose = vi.fn();

const open = async (view: AISettings) => {
  vi.mocked(getAISettings).mockResolvedValue(view);
  render(<AISettingsDialog onClose={onClose} onChanged={onChanged} />);
  await act(async () => {}); // let the initial load finish inside act
  return screen.getByRole("dialog", { name: "AI 설정" });
};

describe("AISettingsDialog", () => {
  beforeEach(() => {
    for (const fn of [getAISettings, saveAISettings, resetAISettings, testAISettings]) vi.mocked(fn).mockReset();
    onChanged.mockReset();
    onClose.mockReset();
  });

  it("keeps a choice made before a late, discarded load answers (development loads twice)", async () => {
    const answers: ((view: AISettings) => void)[] = [];
    vi.mocked(getAISettings).mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    render(
      <StrictMode>
        <AISettingsDialog onClose={onClose} onChanged={onChanged} />
      </StrictMode>
    );
    expect(answers).toHaveLength(2); // StrictMode mounts, unmounts and mounts again
    await act(async () => answers[1](adminView()));
    const dialog = screen.getByRole("dialog", { name: "AI 설정" });
    await userEvent.selectOptions(within(dialog).getByLabelText("제공자"), "custom");
    await act(async () => answers[0](adminView())); // the first, discarded load answers last
    expect(within(dialog).getByLabelText("제공자")).toHaveValue("custom");
    expect(within(dialog).getByLabelText("서버 주소")).toBeInTheDocument();
  });

  it("shows members the current model and that only admins can change it", async () => {
    const dialog = await open({ source: "file", provider: "openai", model: "gpt-4o-mini", can_edit: false, error: null });
    expect(await within(dialog).findByText("현재 모델: gpt-4o-mini")).toBeInTheDocument();
    expect(within(dialog).getByText(/관리자만 바꿀 수 있습니다/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("모델")).not.toBeInTheDocument();
  });

  it("tells members when no AI is configured", async () => {
    const dialog = await open({ source: "none", provider: "openrouter", model: "m", can_edit: false, error: null });
    expect(await within(dialog).findByText("AI가 아직 설정되지 않았습니다.")).toBeInTheDocument();
  });

  it("shows load errors", async () => {
    vi.mocked(getAISettings).mockRejectedValue(new Error("로그인이 필요합니다"));
    render(<AISettingsDialog onClose={onClose} onChanged={onChanged} />);
    await act(async () => {});
    expect(await screen.findByRole("alert")).toHaveTextContent("로그인이 필요합니다");
  });

  it("loads the current values and never shows the saved key", async () => {
    const dialog = await open(adminView());
    expect(await within(dialog).findByLabelText("모델")).toHaveValue("openai/gpt-oss-120b");
    expect(within(dialog).getByLabelText("제공자")).toHaveValue("openrouter");
    const key = within(dialog).getByLabelText("API 키");
    expect(key).toHaveValue("");
    expect(key).toHaveAttribute("type", "password");
    expect(key).toHaveAttribute("placeholder", "저장된 키 …1234 (바꾸려면 새 키를 입력)");
    expect(within(dialog).getByText(/~\/\.kanvas-studio\/ai-settings\.json/)).toBeInTheDocument();
    expect(within(dialog).getByText("저장된 설정 파일을 사용 중입니다.")).toBeInTheDocument();
  });

  it.each([
    ["default", /서버 기본 설정\(\.env\)을 사용 중/],
    ["none", /AI가 아직 설정되지 않았습니다/],
  ] as const)("explains the %s state", async (source, text) => {
    const dialog = await open(adminView({ source, has_key: false, key_hint: "" }));
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
  });

  it("saves only what changed and keeps the saved key when none is typed", async () => {
    vi.mocked(saveAISettings).mockResolvedValue(adminView({ model: "openai/gpt-4o-mini" }));
    const dialog = await open(adminView());
    const model = await within(dialog).findByLabelText("모델");
    const save = within(dialog).getByRole("button", { name: "저장" });
    expect(save).toBeDisabled(); // nothing changed yet

    await userEvent.clear(model);
    await userEvent.type(model, "  openai/gpt-4o-mini ");
    await userEvent.click(save);
    expect(saveAISettings).toHaveBeenCalledWith({
      provider: "openrouter", model: "openai/gpt-4o-mini", base_url: undefined, api_key: undefined,
    });
    expect(await within(dialog).findByRole("status")).toHaveTextContent("저장했습니다");
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ model: "openai/gpt-4o-mini" }));
    expect(within(dialog).getByLabelText("API 키")).toHaveValue("");
  });

  it("sends a newly typed key", async () => {
    vi.mocked(saveAISettings).mockResolvedValue(adminView({ key_hint: "…9999" }));
    const dialog = await open(adminView());
    await userEvent.type(await within(dialog).findByLabelText("API 키"), "sk-new-key-9999");
    await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(saveAISettings).toHaveBeenCalledWith(expect.objectContaining({ api_key: "sk-new-key-9999" }));
  });

  it("switching provider swaps the default model but keeps a model the user typed", async () => {
    const dialog = await open(adminView());
    const provider = await within(dialog).findByLabelText("제공자");
    await userEvent.selectOptions(provider, "openai");
    expect(within(dialog).getByLabelText("모델")).toHaveValue("gpt-4o-mini");
    expect(within(dialog).getByLabelText("API 키")).toHaveAttribute("placeholder", "키를 입력하세요");

    const model = within(dialog).getByLabelText("모델");
    await userEvent.clear(model);
    await userEvent.type(model, "my-own-model");
    await userEvent.selectOptions(provider, "openrouter");
    expect(within(dialog).getByLabelText("모델")).toHaveValue("my-own-model");
  });

  it("local providers ask for a server address and make the key optional", async () => {
    vi.mocked(saveAISettings).mockResolvedValue(adminView({ provider: "ollama", model: "llama3.1", base_url: "http://localhost:11434/v1", has_key: false, key_hint: "" }));
    const dialog = await open(adminView());
    await userEvent.selectOptions(await within(dialog).findByLabelText("제공자"), "ollama");
    expect(within(dialog).getByLabelText("모델")).toHaveValue("llama3.1");
    expect(within(dialog).getByLabelText("API 키 (필요한 경우만)")).toBeInTheDocument();
    expect(within(dialog).getByText(/host\.docker\.internal:11434/)).toBeInTheDocument();

    const url = within(dialog).getByLabelText("서버 주소");
    expect(url).toHaveAttribute("placeholder", "http://host.docker.internal:11434/v1");
    await userEvent.type(url, " http://localhost:11434 ");
    await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(saveAISettings).toHaveBeenCalledWith({
      provider: "ollama", model: "llama3.1", base_url: "http://localhost:11434", api_key: undefined,
    });
  });

  it("the custom provider has no default model and shows the example address", async () => {
    const dialog = await open(adminView());
    await userEvent.selectOptions(await within(dialog).findByLabelText("제공자"), "custom");
    expect(within(dialog).getByLabelText("모델")).toHaveValue("");
    expect(within(dialog).getByLabelText("서버 주소")).toHaveAttribute("placeholder", "https://example.com/v1");
    expect(within(dialog).queryByText(/host\.docker\.internal/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled(); // the model is required
  });

  it("shows save errors from the server", async () => {
    vi.mocked(saveAISettings).mockRejectedValue(new Error("API 키를 입력해 주세요"));
    const dialog = await open(adminView({ has_key: false, key_hint: "" }));
    await userEvent.selectOptions(await within(dialog).findByLabelText("제공자"), "openai");
    await userEvent.type(within(dialog).getByLabelText("모델"), "x");
    await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("API 키를 입력해 주세요");
  });

  it("shows a problem with the settings file", async () => {
    const dialog = await open(adminView({ source: "none", error: "설정 파일을 읽을 수 없습니다. 파일 형식을 확인해 주세요" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("설정 파일을 읽을 수 없습니다");
  });

  it("tests the connection, but only for saved settings", async () => {
    vi.mocked(testAISettings).mockResolvedValue({ ok: true, model: "openai/gpt-oss-120b", reply: "ok" });
    const dialog = await open(adminView());
    const test = await within(dialog).findByRole("button", { name: "연결 테스트" });
    expect(test).toBeEnabled();

    await userEvent.type(within(dialog).getByLabelText("API 키"), "x");
    expect(test).toBeDisabled(); // unsaved changes: save first
    await userEvent.clear(within(dialog).getByLabelText("API 키"));
    await userEvent.click(test);
    expect(await within(dialog).findByRole("status")).toHaveTextContent("연결되었습니다. (모델: openai/gpt-oss-120b)");
  });

  it("shows why a connection test failed", async () => {
    vi.mocked(testAISettings).mockRejectedValue(new Error("AI 서비스를 사용할 수 없습니다: API 키가 올바르지 않거나 이 모델을 사용할 권한이 없습니다"));
    const dialog = await open(adminView());
    await userEvent.click(await within(dialog).findByRole("button", { name: "연결 테스트" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("API 키가 올바르지 않");
  });

  it("cannot test when nothing is configured", async () => {
    const dialog = await open(adminView({ source: "none", has_key: false, key_hint: "" }));
    expect(await within(dialog).findByRole("button", { name: "연결 테스트" })).toBeDisabled();
    expect(within(dialog).queryByRole("button", { name: "기본값으로 되돌리기" })).not.toBeInTheDocument();
  });

  it("resets to the server default only after confirmation", async () => {
    vi.mocked(resetAISettings).mockResolvedValue(undefined);
    vi.mocked(getAISettings).mockResolvedValueOnce(adminView());
    const dialog = await open(adminView());
    await userEvent.click(await within(dialog).findByRole("button", { name: "기본값으로 되돌리기" }));
    expect(resetAISettings).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(within(dialog).getByRole("button", { name: "기본값으로 되돌리기" })).toBeInTheDocument();

    vi.mocked(getAISettings).mockResolvedValue(adminView({ source: "default", has_key: true, key_hint: "" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "기본값으로 되돌리기" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "네, 기본값으로" }));
    await waitFor(() => expect(resetAISettings).toHaveBeenCalledTimes(1));
    expect(await within(dialog).findByText(/서버 기본 설정으로 돌아갔습니다/)).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ source: "default" }));
    expect(within(dialog).queryByRole("button", { name: "기본값으로 되돌리기" })).not.toBeInTheDocument();
  });

  it("closes with the close button", async () => {
    const dialog = await open(adminView());
    await userEvent.click(within(dialog).getByRole("button", { name: "닫기" }));
    expect(onClose).toHaveBeenCalled();
  });
});
