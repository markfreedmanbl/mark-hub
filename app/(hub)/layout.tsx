import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, isHubUser, signOut } from "@/auth";

export const dynamic = "force-dynamic";

export default async function HubLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session || !(await isHubUser())) redirect("/login");
  return (
    <div className="shell">
      <nav className="top">
        <Link href="/inbox/needs-me">Needs me</Link>
        <Link href="/inbox/agents">Agents</Link>
        <Link href="/inbox/drafts">Drafts</Link>
        <Link href="/inbox/fyi">FYI</Link>
        <Link href="/inbox/snoozed">Snoozed</Link>
        <Link href="/rules">Rules</Link>
        <Link href="/runs">Runs</Link>
        <Link href="/voice">Voice</Link>
        <span className="spacer" />
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <button type="submit" style={{ padding: "4px 10px", fontSize: 13 }}>Sign out</button>
        </form>
      </nav>
      {children}
    </div>
  );
}
