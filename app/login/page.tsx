import { signIn } from "@/auth";

export default function LoginPage() {
  return (
    <main className="shell" style={{ maxWidth: 420, paddingTop: 80 }}>
      <h1>Mark Hub</h1>
      <p className="muted">Sign in with the allowed Google account.</p>
      <form
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: "/inbox/needs-me" });
        }}
      >
        <button className="primary" type="submit">Sign in with Google</button>
      </form>
    </main>
  );
}
