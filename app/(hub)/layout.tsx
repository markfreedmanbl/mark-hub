import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, isHubUser, signOut } from "@/auth";
import { isDemo } from "@/src/dev/demo";

export const dynamic = "force-dynamic";

export default async function HubLayout({ children }: { children: React.ReactNode }) {
  const demo = isDemo();
  const session = demo ? null : await auth();
  if (!demo && (!session || !(await isHubUser()))) redirect("/login");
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
        {demo ? <span className="badge">demo data</span> : null}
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
