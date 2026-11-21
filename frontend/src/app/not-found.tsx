import Link from "next/link";

export default function NotFound() {
  return <main className="not-found">
    <h1>Page unavailable</h1>
    <p>Return to the StockSophie workspace.</p>
    <Link className="button primary" href="/">Back to Home</Link>
  </main>;
}
