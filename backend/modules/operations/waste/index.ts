export const wasteColumns = [
  "Date", "Batch_ID", "SKU_ID", "Quantity", "Base_Unit", "Value_Of_Loss_USD", "Reason",
] as const;

export function recordBatchWaste<
  B extends { id: string; ingredientId: string; quantity: number },
  W extends { id: string; batchId: string; ingredientId: string; quantity: number },
>(batches: B[], waste: W[], entry: W) {
  const batch = batches.find(item => item.id === entry.batchId && item.ingredientId === entry.ingredientId);
  if (!batch || !Number.isFinite(entry.quantity) || entry.quantity <= 0 ||
    entry.quantity > batch.quantity || waste.some(item => item.id === entry.id)) return null;

  return {
    batches: batches.map(item => item.id === batch.id
      ? { ...item, quantity: Math.round((item.quantity - entry.quantity) * 100) / 100 }
      : item),
    waste: [entry, ...waste],
  };
}
