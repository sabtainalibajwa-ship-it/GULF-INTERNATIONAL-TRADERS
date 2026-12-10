import React, { createContext, useContext } from 'react';
import { BranchId } from '../types/ledger';

const BranchContext = createContext<BranchId>('lahore');

export const BranchProvider: React.FC<{
  branchId: BranchId;
  children: React.ReactNode;
}> = ({ branchId, children }) => (
  <BranchContext.Provider value={branchId}>{children}</BranchContext.Provider>
);

export function useActiveBranchId(): BranchId {
  return useContext(BranchContext);
}
