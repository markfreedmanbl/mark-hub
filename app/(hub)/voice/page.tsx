import { VoiceConsole } from "./VoiceConsole";

export default function VoicePage() {
  return (
    <main>
      <h1>Voice</h1>
      <p className="muted">Commands refer to the numbers in your latest digest. Try: "list drafts", "approve 1", "snooze 2 tomorrow".</p>
      <VoiceConsole />
    </main>
  );
}
