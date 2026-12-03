import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { env } from "@/src/config/env";
import { isDemo } from "@/src/dev/demo";

/**
 * Hub sign-in: Google only, restricted to HUB_ALLOWED_EMAIL. Anyone else is
 * refused at sign-in. Sessions are JWT cookies (no database).
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  session: { strategy: "jwt" },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: { params: { prompt: "select_account" } },
    }),
  ],
  callbacks: {
    signIn({ profile }) {
      const allowed = env().HUB_ALLOWED_EMAIL?.toLowerCase();
      const email = profile?.email?.toLowerCase();
      return !!allowed && !!email && email === allowed && profile?.email_verified !== false;
    },
    session({ session, token }) {
      if (token.email) session.user.email = token.email;
      return session;
    },
  },
  pages: { signIn: "/login" },
});

/** Route-handler helper: is the request from Mark's hub session? */
export async function isHubUser(): Promise<boolean> {
  if (isDemo()) return true;
  const session = await auth();
  const allowed = env().HUB_ALLOWED_EMAIL?.toLowerCase();
  return !!session?.user?.email && session.user.email.toLowerCase() === allowed;
}
