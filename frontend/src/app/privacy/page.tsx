import { PageFrame } from '@/components/layout/PageFrame';

export const metadata = { title: 'Privacy Policy' };

export default function PrivacyPage() {
  return (
    <PageFrame narrow>
      <h1 style={{ font: '700 28px var(--head)' }}>Privacy Policy</h1>
      <div className="stack muted" style={{ lineHeight: 1.7 }}>
        <p className="faint">Effective date: December 7, 2026</p>
        <p>
          <b>Local browser tools:</b> The document, media, design, developer, and everyday utility tools marked Local run strictly inside your browser. Your files and pasted text stay on your device and are never uploaded to our servers.
        </p>
        <p>
          <b>Google Sign-In and synced tools:</b> If you sign in with Google, we store your Google account identifier, name, email address, and avatar URL alongside the items you explicitly choose to sync: bookmarks, code snippets and prompts, saved color palettes and presets, clipboard drops, and focus/habit logs.
        </p>
        <p>
          <b>End-to-end encrypted vault:</b> Two-factor authenticator secrets and Secure Notes are encrypted on your device using a vault passphrase only you know. Our server stores only the encrypted ciphertext and cannot read your secrets or recover a lost passphrase or recovery key.
        </p>
        <p>
          <b>No third-party tracking:</b> Ultimate Util does not run third-party advertising trackers or sell or share your personal data.
        </p>
        <p>
          <b>Your data controls:</b> You can export all synced data or permanently delete your account and stored data at any time from the Account page.
        </p>
      </div>
    </PageFrame>
  );
}
