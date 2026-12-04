"use client";

import { useEffect, useState, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import { CoffeeIcon, KeyIcon, PhoneIcon } from "@/components/icons";
import { Modal, styles } from "@/components/ui";
import { getAuthConfig, type User } from "@/lib/api";

/** The developer's KakaoPay transfer code: on a phone it opens KakaoPay, on a computer it is shown as a QR code. */
export const SUPPORT_LINK = "https://qr.kakaopay.com/Ej7teIvXy";
const DEVELOPER = { name: "박한울", url: "https://github.com/hanwool-park" };

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** The address a phone can open: this one, unless it is this computer's own name; then the office-network one. */
export const phoneAddress = (publicUrl: string | null) =>
  LOCAL_HOSTS.includes(window.location.hostname) ? publicUrl : window.location.origin;

const Section = ({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) => (
  <section className="border-t border-[var(--stroke)] pt-4 first:border-t-0 first:pt-0">
    <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--support)]">
      {icon}
      {title}
    </h3>
    <div className="mt-2 space-y-2 text-sm leading-6 text-[var(--muted)]">{children}</div>
  </section>
);

const Qr = ({ value, title, children }: { value: string; title: string; children: ReactNode }) => (
  <div className="flex items-center gap-3 rounded-xl bg-[var(--tint)] p-3">
    <QRCodeSVG value={value} size={104} marginSize={2} title={title} className="shrink-0 rounded-lg" />
    <div className="min-w-0">{children}</div>
  </div>
);

type SettingsDialogProps = {
  user: User;
  onClose: () => void;
  onChangePassword: () => void;
  onManageUsers: () => void;
  onSignOut: () => void;
};

export const SettingsDialog = ({ user, onClose, onChangePassword, onManageUsers, onSignOut }: SettingsDialogProps) => {
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  useEffect(() => {
    getAuthConfig()
      .then((config) => setPublicUrl(config.public_url))
      .catch(() => {});
  }, []);
  const address = phoneAddress(publicUrl);

  return (
    <Modal title="설정" onClose={onClose}>
      <div className="space-y-4">
        <Section title="계정" icon={<KeyIcon />}>
          <p>
            <strong className="text-[var(--support)]">{user.username}</strong>님으로 로그인했어요
            {user.role === "admin" ? " (관리자)" : ""}.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onChangePassword} className={styles.secondary}>
              비밀번호 변경
            </button>
            {user.role === "admin" && (
              <button type="button" onClick={onManageUsers} className={styles.secondary}>
                사용자 관리
              </button>
            )}
            <button type="button" onClick={onSignOut} className={styles.secondary}>
              로그아웃
            </button>
          </div>
        </Section>

        <Section title="휴대폰·태블릿에서 앱으로 쓰기" icon={<PhoneIcon />}>
          <p>
            설치 없이 브라우저로 열고, 홈 화면이나 Dock에 추가하면 앱처럼 쓸 수 있어요. 보드는 관리자 컴퓨터에
            저장돼요.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="text-[var(--support)]">iPhone·iPad</strong>: Safari의 공유 버튼 → 홈 화면에 추가
            </li>
            <li>
              <strong className="text-[var(--support)]">Mac</strong>: Safari의 파일 메뉴 → Dock에 추가
            </li>
            <li>
              <strong className="text-[var(--support)]">Chrome·Edge</strong>: 주소창의 설치 아이콘이나 메뉴 → 앱으로
              설치
            </li>
          </ul>
          <p>홈 화면에 추가한 앱은 Safari와 따로 로그인 정보를 가져서, 처음 열 때 한 번 더 로그인해요.</p>
          {address ? (
            <Qr value={address} title="이 앱 주소 QR 코드">
              <p>휴대폰 카메라로 찍으면 이 주소가 열려요.</p>
              <p className="break-all font-semibold text-[var(--support)]">{address}</p>
            </Qr>
          ) : (
            <p>
              지금은 이 컴퓨터 이름(localhost)으로 열려 있어 휴대폰에서는 열 수 없어요. 같은 와이파이에서 서버
              컴퓨터의 IP 주소로 접속하세요. 예: http://192.168.0.10:8000
            </p>
          )}
        </Section>

        <Section title="개발자에게 커피 한 잔" icon={<CoffeeIcon className="h-4 w-4 text-[var(--accent)]" />}>
          <p>
            Kanvas Studio는 13년 차 SCM 전문가가 퇴근하고 밤마다 AI와 함께 조금씩 만들고 있어요. 팀 업무가 단톡방과
            엑셀에 흩어지지 않고 한눈에 보였으면 해서 시작했어요.
          </p>
          <p>
            누구나 무료로 내려받아 쓸 수 있게 공개하고 있어요. Kanvas Studio가 팀에 작은 도움이 되었다면, 커피 한
            잔으로 응원해 주세요.
          </p>
          <p>보내 주신 마음은 새 기능을 만드는 데 소중히 쓸게요. 늘 고마워요.</p>
          <a
            href={SUPPORT_LINK}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-sm font-bold text-[var(--base)] transition hover:brightness-125"
          >
            <CoffeeIcon className="h-5 w-5" />
            커피 한 잔 보내기
          </a>
          {/* A computer cannot open KakaoPay; its camera-less owner scans this with their phone instead. */}
          <div className="hidden sm:block">
            <Qr value={SUPPORT_LINK} title="카카오페이 송금 QR 코드">
              <p>휴대폰 카메라로 찍으면 카카오페이로 보낼 수 있어요.</p>
            </Qr>
          </div>
        </Section>

        <p className="border-t border-[var(--stroke)] pt-3 text-xs text-[var(--muted)]">
          Kanvas Studio · 만든 사람{" "}
          <a href={DEVELOPER.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
            {DEVELOPER.name}
          </a>
        </p>
      </div>
    </Modal>
  );
};
