import type { Metadata } from "next";
import { Login } from "@/features/login";

export const metadata: Metadata = {
  title: "Sign in | StockSophie",
};

export default function LoginPage() {
  return <Login />;
}
