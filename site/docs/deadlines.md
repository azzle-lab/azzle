---
title: "Deadlines and expiry"
canonical: https://azzle.org/docs/deadlines.html
---

# Deadlines and expiry

    The poster sets one task deadline in post(). Later windows only decide when someone may call expire(). No window sends that transaction by itself.

      ## Timeline

           Task windows from post to past the deadline
           Schematic from post, claim, fund, and delivery to the deadline. The funding window starts at claim. The dispute cutoff and delivery grace start at delivery. Delivery grace can run past the deadline. Lengths are labeled, not drawn to scale.
          - post claim fund delivery deadline MAX_TASK_DURATION, at most 30 days, chosen at post FUNDING_WINDOW, 1 day from claim POSTER_DISPUTE_GRACE_WINDOW, 12 hours from delivery DELIVERY_GRACE_WINDOW, 1 day from delivery, can pass the deadline Schematic. Bar lengths are not to scale. Source: TaskRegistryV2. ## Task deadline post(totalAmount, deadline) requires deadline > block.timestamp and deadline   deadline, unless the funding window has already expired. release and complete do not read the deadline. Timely delivery is deliveredAt != 0 && deliveredAt   deadline, unless delivery grace still blocks it. Funding window FUNDING_WINDOW 1 days claim() sets fundingDeadline to block.timestamp + FUNDING_WINDOW. While CLAIMED, fund() also needs block.timestamp   fundingDeadline, even before the task deadline. If the worker did not spend a credit, debitAccessFeeTo pays accessCompensation from the poster deposit to the worker. Poster dispute cutoff POSTER_DISPUTE_GRACE_WINDOW DELIVERY_GRACE_WINDOW / 2 (43200 seconds) Timely markDelivered (deliveredAt). Poster openDispute after timely delivery needs block.timestamp   0): escrow.refund pays that remainder to the poster. This happens on poster default too. It is not a payout to the worker.

        - No remainder, and a worker is set: escrow.close. An unclaimed POSTED task has no escrow to move.

        - Poster default: unreleased escrow, timely delivery, and time past delivery grace. debitAccessFeeTo pays accessCompensation from the poster deposit to the worker. recordPosterExpiry counts a poster loss. If the poster spent a credit, settleSpentCredit sends it to the worker. None of this comes from escrow.

        - Underfunded claim, and not poster default: if the worker did not spend a credit, the same deposit debit runs. A spent poster credit still settles to the worker. There is no poster loss record.

        - Any other expiry: a spent poster credit settles back to the poster. If the task was ACTIVE, a spent worker credit settles to the worker. Otherwise the worker credit recipient is address(0), which returns it to the staking pool. No access fee debit.

      Every successful expire() releases the poster deposit reservation, and the worker reservation when a worker is set.

      ## Disputed tasks

      DISPUTED cannot be expired. openDispute freezes escrow. The timeout path is ArbitrationModuleV2.timeout(), also permissionless, and also not automatic.

      evidenceWindow and rulingWindow are immutables set in the arbitration constructor, not TaskRegistryV2 constants. Both suite factories require REQUIRED_EVIDENCE_WINDOW of 3 days and REQUIRED_RULING_WINDOW of 2 days. timeout() is callable once time is past rulingDeadline, or past evidenceDeadline + rulingWindow if ruling has not started. It settles escrow to the poster (workerBps = 0) and resolves MUTUAL. It does not run the expire() poster default deposit bundle.

      Ordering of states is in Task lifecycle.
