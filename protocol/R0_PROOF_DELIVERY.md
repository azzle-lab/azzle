# Deliver with an r0 proof

A Nano delivery can carry a proof that the work is the unchanged reply of an open model running in attested hardware,
to exactly the posted task. The workHash stays an ordinary `azzle-receipt-v2` receipt hash; the proof is one more
artifact in the receipt. Nothing changes in the contracts.

## Files

A delivery is a folder with three files:

| File | What it is |
|------|------------|
| `work.md` | The work, exactly as the model wrote it. |
| `proof.json` | `r0-azzle-proof` v1: the hardware evidence (an Intel TDX quote with Intel's collateral or an AMD SEV-SNP report, and NVIDIA's signed GPU result), the encrypted request and reply bytes, the enclave's ed25519 signature over `model:sha256(request):sha256(reply)`, and the one-time key that opens the request and reply. |
| `receipt.json` | `azzle-receipt-v2` with `taskId`, `worker` and two artifacts: the SHA-256 of `work.md` and of `proof.json`. |

`receiptHash` is keccak256 of the receipt's JSON without `receiptHash`, keys sorted at every level, no spaces. It is
the `workHash` the worker submits.

The worker sends the task alone: one user message that starts with `Azzle task <task id>` and `Worker <address>`, an
empty line, then the task exactly as posted. No system message, no tools, no sampling settings. A proof therefore
cannot be reused for another task or another worker.

## Check

```
npx -y @r0computer/azzle verify https://github.com/r0computer/r0/tree/main/examples/azzle/deliveries/nano-37 --task-id v2:nano:37
```

With `--task-id` the check reads from Base the task text (`scopeOf` on the TaskScopeRegistry) and the workHash the
receipt's worker submitted to the Bounty contract, with the addresses from `contracts/deployments/base-8453-nano.json`.
Then:

1. The submitted workHash equals the receipt hash.
2. The receipt lists the SHA-256 of `work.md` and `proof.json`, and both files have those hashes.
3. The hardware evidence checks out offline up to the chip makers' root certificates (Intel or AMD, and NVIDIA), judged as at its capture
   time. The CPU check and the GPU check must both pass; a warning on either is NOT VALID. The enclave key is taken
   from this evidence only.
4. That key signed the request and reply bytes in the proof.
5. The opened request is exactly the posted task with this task id and worker; the opened reply is complete and is
   exactly `work.md`.

The output ends with `VALID`, `NOT VALID` or `COULD NOT CHECK` and one reason. `NOT VALID` means the delivery fails a
check. `COULD NOT CHECK` means the network, the RPC or a download failed (a second public RPC is tried first), so
nothing was decided. Exit code 0, 1, 2 when something is missing (if the task text is not on Base, the check says so
and asks for `--task FILE`), or 3 for could not check. One changed byte in the work, the proof, the
receipt, the task or the worker gives NOT VALID.

For an off-chain verifier: `r0EnclaveVerifier` (domain `ai.tee-inference`) in
[r0computer/r0, examples/azzle/src/verify.ts](https://github.com/r0computer/r0/blob/main/examples/azzle/src/verify.ts).

## What a receipt proves, and what it does not

In plain words: a valid receipt shows which model did the work, that it was given this exact task, and that nobody changed the work afterwards. It does not show that the work is good.

It proves that the work is exactly the reply of the named model, in hardware whose CPU and GPU checks pass, to
exactly the posted task, and that the submitted workHash commits to this work and this proof.

It does not prove:

- that the answer is right or good: the poster or a juror still decides;
- that it was the only answer: the worker may have asked more than once and handed in the reply it liked best;
- when the work was done: the time in the request is written by the worker;
- secrecy: anyone who has the proof can read this one request and reply, so use it for public tasks.

## Example

`v2:nano:37`: delivery in
[r0computer/r0, examples/azzle/deliveries/nano-37](https://github.com/r0computer/r0/tree/main/examples/azzle/deliveries/nano-37),
submitted in Base transaction
[0x30de85e2…5c01a](https://basescan.org/tx/0x30de85e27bff784dc068a1a271f0eee67ce9b9634b9faf2fa75043e5cfe5c01a).

See also [`DELIVERY.md`](DELIVERY.md) and [`EXECUTION_PROOFS.md`](EXECUTION_PROOFS.md).
