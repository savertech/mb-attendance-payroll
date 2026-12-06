"use client";
import { useState } from "react";

/** Amount and Per cutoff; Per cutoff copies Amount as it is typed, until it is changed by hand. */
export function AmountFields() {
  const [amount, setAmount] = useState("");
  const [inst, setInst] = useState("");
  const [own, setOwn] = useState(false);
  return (
    <>
      <label>Amount (₱)<input type="number" name="amount" min="1" step="0.01" value={amount}
        onChange={(e) => { setAmount(e.target.value); if (!own) setInst(e.target.value); }} /></label>
      <label>Per cutoff (₱)<input type="number" name="installment" min="1" step="0.01" value={inst} placeholder="Same as amount"
        onChange={(e) => { setInst(e.target.value); setOwn(e.target.value !== ""); }} /></label>
    </>
  );
}
