import { useEffect, useRef } from 'react';
import { transactionsDB, accountsDB, creditcardsDB, settingsDB } from '../lib/pouchdb';
import { sharedDataService, getHouseholdId } from '../lib/localdb-services';

const PUBLISH_DEBOUNCE_MS = 500;

export function useHouseholdPublisher(isOwner: boolean) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const publishingRef = useRef(false);
  const pendingRef = useRef(false);

  useEffect(() => {
    if (!isOwner) return;

    let cancelled = false;

    const runPublish = async () => {
      if (cancelled) return;
      if (publishingRef.current) {
        pendingRef.current = true;
        return;
      }

      publishingRef.current = true;
      try {
        const hid = await getHouseholdId();
        await sharedDataService.publishSnapshot(hid);
      } catch (e) {
        console.error('Failed to publish shared snapshot', e);
      } finally {
        publishingRef.current = false;
        if (pendingRef.current && !cancelled) {
          pendingRef.current = false;
          schedulePublish();
        }
      }
    };

    const schedulePublish = () => {
      if (cancelled) return;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void runPublish();
      }, PUBLISH_DEBOUNCE_MS);
    };

    // Initial publish
    schedulePublish();

    // Watch for changes
    const txChanges = transactionsDB
      .changes({ since: 'now', live: true, include_docs: false })
      .on('change', schedulePublish);

    const accChanges = accountsDB
      .changes({ since: 'now', live: true, include_docs: false })
      .on('change', schedulePublish);

    const ccChanges = creditcardsDB
      .changes({ since: 'now', live: true, include_docs: false })
      .on('change', schedulePublish);

    const settingsChanges = settingsDB
      .changes({ since: 'now', live: true, include_docs: false })
      .on('change', schedulePublish);

    return () => {
      cancelled = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      txChanges.cancel();
      accChanges.cancel();
      ccChanges.cancel();
      settingsChanges.cancel();
    };
  }, [isOwner]);
}
