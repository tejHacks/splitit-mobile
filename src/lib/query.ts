import { QueryClient, useQuery } from '@tanstack/react-query';
import { api } from './api';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: 1 } },
});

export const keys = { wallet: ['wallet'], baskets: ['baskets'], basket: (id: string) => ['basket', id], banks: ['banks'] };

export const useWallet = () => useQuery({ queryKey: keys.wallet, queryFn: api.wallet });
export const useBaskets = () => useQuery({ queryKey: keys.baskets, queryFn: api.baskets });
export const useBasket = (id: string) => useQuery({ queryKey: keys.basket(id), queryFn: () => api.basket(id) });

/** After money moves, everything showing a balance or a basket is stale. */
export const refreshMoney = () => Promise.all([
  queryClient.invalidateQueries({ queryKey: keys.wallet }),
  queryClient.invalidateQueries({ queryKey: keys.baskets }),
  queryClient.invalidateQueries({ queryKey: ['basket'] }),
]);
