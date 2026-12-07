import { PageFrame } from '@/components/layout/PageFrame';

export const metadata = { title: 'Terms of Service' };

export default function TermsPage() {
  return (
    <PageFrame narrow>
      <h1 style={{ font: '700 28px var(--head)' }}>Terms of Service</h1>
      <div className="stack muted" style={{ lineHeight: 1.7 }}>
        <p className="faint">Effective date: December 7, 2026</p>
        <p>
          <b>As-is service:</b> Ultimate Util provides browser-based utilities and optional cloud sync tools on an &ldquo;as is&rdquo; basis without warranties of any kind. Always verify critical outputs—especially converted documents, media exports, and cryptographic keys—before relying on them.
        </p>
        <p>
          <b>Encrypted vault responsibility:</b> You are solely responsible for safeguarding your vault passphrase and recovery key. If both are lost, end-to-end encrypted Secure Notes and 2FA entries cannot be decrypted or recovered.
        </p>
        <p>
          <b>Acceptable use:</b> Do not use synced tools to store or distribute illegal or malicious material, attempt unauthorized access to other accounts, or overload the service.
        </p>
        <p>
          <b>Account termination:</b> You may delete your account and associated data at any time from the Account page. We reserve the right to suspend accounts that abuse the platform.
        </p>
      </div>
    </PageFrame>
  );
}
