import { useState, type FormEvent } from "react";
import type { TokenStore } from "./token.js";

/** Asks for the access token and hands it to the in-memory store. */
export function TokenForm({ store }: { store: TokenStore }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      store.set(value);
      setValue("");
      setError(null);
    } catch {
      setError("Paste the access token you were issued.");
    }
  }

  return (
    <form onSubmit={submit}>
      <label>
        Access token
        <input
          type="password"
          autoComplete="off"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </label>
      {error !== null && <p role="alert">{error}</p>}
      <button type="submit">Sign in</button>
    </form>
  );
}
