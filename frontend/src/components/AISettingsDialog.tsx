"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  getAISettings,
  resetAISettings,
  saveAISettings,
  testAISettings,
  type AIProvider,
  type AISettings,
} from "@/lib/api";
import { ConfirmPanel, Modal, styles } from "@/components/ui";

const SETTINGS_FILE = "~/.kanvas-studio/ai-settings.json";

// Examples only: the field accepts any model name the provider offers.
const MODEL_SUGGESTIONS: Record<AIProvider, string[]> = {
  openrouter: ["openai/gpt-oss-120b", "openai/gpt-4o-mini", "google/gemini-2.0-flash-001"],
  openai: ["gpt-4o-mini", "gpt-4.1-mini"],
  ollama: ["llama3.1", "qwen2.5"],
  custom: [],
};

const SOURCE_TEXT: Record<AISettings["source"], string> = {
  file: "저장된 설정 파일을 사용 중입니다.",
  default: "설정 파일이 없어 서버 기본 설정(.env)을 사용 중입니다. 아래에서 저장하면 설정 파일이 우선합니다.",
  none: "AI가 아직 설정되지 않았습니다. API 키를 입력해 저장해 주세요.",
};

type AISettingsDialogProps = {
  onClose: () => void;
  /** Called whenever the saved settings change, so the chat can show the current model. */
  onChanged: (settings: AISettings) => void;
};

export const AISettingsDialog = ({ onClose, onChanged }: AISettingsDialogProps) => {
  const [settings, setSettings] = useState<AISettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [provider, setProvider] = useState<AIProvider>("openrouter");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const applySettings = (next: AISettings) => {
    setSettings(next);
    setProvider(next.provider);
    setModel(next.model);
    setBaseUrl(next.base_url ?? "");
    setApiKey("");
  };

  useEffect(() => {
    let current = true; // an answer for an unmounted dialog (React mounts twice in development) must not reset edits
    getAISettings()
      .then((next) => current && applySettings(next))
      .catch((err) => current && setLoadError(err instanceof Error ? err.message : "설정을 불러오지 못했습니다"));
    return () => {
      current = false;
    };
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "문제가 발생했습니다");
    } finally {
      setBusy(false);
    }
  };

  const providers = settings?.providers ?? [];
  const info = providers.find((item) => item.id === provider);
  const dirty =
    settings !== null &&
    (provider !== settings.provider ||
      model.trim() !== settings.model ||
      (info?.needs_url ? baseUrl.trim() !== (settings.base_url ?? "") : false) ||
      apiKey !== "");

  const handleProviderChange = (id: AIProvider) => {
    const previous = providers.find((item) => item.id === provider);
    const next = providers.find((item) => item.id === id);
    // Swap in the new provider's default model only when the field still holds the old default (or nothing).
    if (!model.trim() || model === previous?.default_model) setModel(next?.default_model ?? "");
    setProvider(id);
    setApiKey("");
  };

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    run(async () => {
      const saved = await saveAISettings({
        provider,
        model: model.trim(),
        base_url: info?.needs_url ? baseUrl.trim() : undefined,
        api_key: apiKey ? apiKey : undefined,
      });
      applySettings(saved);
      onChanged(saved);
      setMessage("저장했습니다. 바로 적용됩니다.");
    });
  };

  const handleTest = () =>
    run(async () => {
      const result = await testAISettings();
      setMessage(`연결되었습니다. (모델: ${result.model})`);
    });

  const handleReset = () =>
    run(async () => {
      await resetAISettings();
      const fresh = await getAISettings();
      applySettings(fresh);
      onChanged(fresh);
      setConfirmingReset(false);
      setMessage("설정 파일을 삭제했습니다. 서버 기본 설정으로 돌아갔습니다.");
    });

  let body;
  if (loadError) {
    body = <p role="alert" className={styles.error}>{loadError}</p>;
  } else if (!settings) {
    body = <p className="text-sm text-[var(--muted)]">설정을 불러오는 중...</p>;
  } else if (!settings.can_edit) {
    body = (
      <div className="space-y-3 text-sm leading-6">
        <p className="text-[var(--support)]">
          {settings.source === "none" ? "AI가 아직 설정되지 않았습니다." : `현재 모델: ${settings.model}`}
        </p>
        <p className="text-[var(--muted)]">AI 모델과 API 키는 관리자만 바꿀 수 있습니다.</p>
      </div>
    );
  } else {
    body = (
      <form onSubmit={handleSave} className="space-y-4">
        <p className="text-sm text-[var(--muted)]">{SOURCE_TEXT[settings.source]}</p>
        {settings.error && <p role="alert" className={styles.error}>{settings.error}</p>}

        <div>
          <label htmlFor="ai-provider" className={styles.label}>제공자</label>
          <select
            id="ai-provider"
            value={provider}
            onChange={(event) => handleProviderChange(event.target.value as AIProvider)}
            className={styles.input}
          >
            {providers.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </div>

        {info?.needs_url && (
          <div>
            <label htmlFor="ai-base-url" className={styles.label}>서버 주소</label>
            <input
              id="ai-base-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder={info.base_url || "https://example.com/v1"}
              className={styles.input}
            />
            {provider === "ollama" && (
              <p className="mt-1 text-xs text-[var(--muted)]">
                Docker 안에서 이 컴퓨터의 Ollama에 연결하려면 http://host.docker.internal:11434 를 쓰세요.
              </p>
            )}
          </div>
        )}

        <div>
          <label htmlFor="ai-model" className={styles.label}>모델</label>
          <input
            id="ai-model"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            list="ai-model-suggestions"
            required
            className={styles.input}
          />
          <datalist id="ai-model-suggestions">
            {MODEL_SUGGESTIONS[provider].map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>

        <div>
          <label htmlFor="ai-api-key" className={styles.label}>
            {info?.needs_key ? "API 키" : "API 키 (필요한 경우만)"}
          </label>
          <input
            id="ai-api-key"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            autoComplete="off"
            placeholder={
              settings.has_key && settings.provider === provider
                ? `저장된 키 ${settings.key_hint ?? ""} (바꾸려면 새 키를 입력)`
                : "키를 입력하세요"
            }
            className={styles.input}
          />
        </div>

        <p className="rounded-lg bg-[var(--tint)] px-3 py-2 text-xs leading-5 text-[var(--muted)]">
          설정은 이 컴퓨터의 JSON 파일({SETTINGS_FILE})에 저장되며 모든 사용자가 같은 설정을 씁니다. API 키는
          화면에 다시 표시되지 않고, 파일을 직접 고쳐도 바로 적용됩니다.
        </p>

        {error && <p role="alert" className={styles.error}>{error}</p>}
        {message && <p role="status" className="text-sm font-medium text-[var(--support)]">{message}</p>}

        {confirmingReset ? (
          <ConfirmPanel
            message="저장된 설정 파일을 삭제하고 서버 기본 설정(.env)으로 되돌릴까요?"
            confirmLabel="네, 기본값으로"
            busy={busy}
            onConfirm={handleReset}
            onCancel={() => setConfirmingReset(false)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy || !dirty || !model.trim()} className={styles.primary}>
              저장
            </button>
            <button
              type="button"
              onClick={handleTest}
              disabled={busy || dirty || settings.source === "none"}
              title={dirty ? "먼저 저장한 뒤 테스트하세요" : undefined}
              className={styles.secondary}
            >
              연결 테스트
            </button>
            {settings.source === "file" && (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                disabled={busy}
                className={`${styles.danger} ml-auto`}
              >
                기본값으로 되돌리기
              </button>
            )}
          </div>
        )}
      </form>
    );
  }

  return (
    <Modal title="AI 설정" onClose={onClose} dismissOnOutsideClick={false}>
      {body}
    </Modal>
  );
};
