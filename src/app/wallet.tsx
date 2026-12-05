import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { api } from '@/lib/api';
import { refreshMoney } from '@/lib/query';

/**
 * splitit://wallet?reference=… lands here if the OS hands the checkout redirect
 * to the app instead of the in-app browser (some Android browsers do). Confirm and go home.
 */
export default function WalletReturn() {
  const { reference } = useLocalSearchParams<{ reference?: string }>();
  useEffect(() => {
    if (reference) void api.confirmTopup(reference).then(refreshMoney, () => {});
  }, [reference]);
  return <Redirect href="/" />;
}
