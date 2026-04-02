import { useState } from "react";
import LoginPage from "./LoginPage";
import StockPage from "./StockPage";

const SUPABASE_URL = "https://ffzynpmrewubjvkytgsw.supabase.co";
const SUPABASE_KEY = "sb_publishable_h0chPLTKLFZsMVsMn755Cw_5d5scRoW";

async function apiLogout(token) {
  await fetch(SUPABASE_URL + "/auth/v1/logout", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_KEY,
      "Authorization": "Bearer " + token,
    },
  });
}

export default function App() {
  var [session, setSession] = useState(null);

  function handleLogin(data) { setSession(data); }

  async function handleLogout() {
    if (session && session.access_token) {
      await apiLogout(session.access_token);
    }
    setSession(null);
  }

  if (!session) return <LoginPage onLogin={handleLogin} />;
  return <StockPage onLogout={handleLogout} />;
}
