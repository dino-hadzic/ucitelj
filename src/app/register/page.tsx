import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { currentUser } from "@/server/auth/session";

export default async function Register() {
  if (await currentUser()) redirect("/learn");
  return <AuthForm mode="register" />;
}
