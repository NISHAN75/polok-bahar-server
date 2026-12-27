// Accounting maths. Pure: no database. All amounts are whole paisa.
// A row: { date, account, amount (+ money in, - money out), kind }

const sum = (rows) => rows.reduce((total, row) => total + row.amount, 0);

export function balances(rows, asOf) {
  const upTo = rows.filter((r) => r.date <= asOf);
  const cash = sum(upTo.filter((r) => r.account === 'cash'));
  const bank = sum(upTo.filter((r) => r.account === 'bank'));
  return { cash, bank, total: cash + bank };
}

// Rows of a period with the balance after each one. "account" is 'cash', 'bank' or empty for both.
export function ledger(rows, { from, to, account }) {
  const own = rows.filter((r) => !account || r.account === account).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  const opening = sum(own.filter((r) => r.date < from));
  let balance = opening;
  const list = own.filter((r) => r.date >= from && r.date <= to).map((r) => ({ ...r, balance: (balance += r.amount) }));
  return { opening, closing: balance, moneyIn: sum(list.filter((r) => r.amount > 0)), moneyOut: -sum(list.filter((r) => r.amount < 0)), rows: list };
}

// Profit is not the same as cash: stock bought is a cost only when it is sold, and a pawn loan
// or its repayment is not an expense or income. Only the interest is.
export function profitAndLoss(rows, sales, { from, to }) {
  const inRange = (r) => r.date >= from && r.date <= to;
  const period = rows.filter(inRange);
  const of = (kind, book) => period.filter((r) => r.kind === kind && (!book || r.book === book));
  const sold = sales.filter(inRange);
  const salesTotal = sold.reduce((t, s) => t + s.total, 0);
  const goodsCost = sold.reduce((t, s) => t + s.cost, 0);
  const interest1 = of('pawnPayment', 1).reduce((t, r) => t + r.interest, 0);
  const interest2 = of('pawnPayment', 2).reduce((t, r) => t + r.interest, 0);
  const byCategory = (kind) => Object.entries(of(kind).reduce((map, r) => {
    map[r.category] = (map[r.category] ?? 0) + Math.abs(r.amount);
    return map;
  }, {})).map(([category, amount]) => ({ category, amount }));
  const otherIncome = sum(of('income'));
  const expense = -sum(of('expense'));
  return {
    sales: salesTotal,
    goodsCost,
    grossProfit: salesTotal - goodsCost,
    interest1,
    interest2,
    otherIncome,
    expense,
    netProfit: salesTotal - goodsCost + interest1 + interest2 + otherIncome - expense,
    incomeByCategory: byCategory('income'),
    expenseByCategory: byCategory('expense'),
    // Sold pieces with no purchase record: their cost is unknown, so the profit shown is too high.
    unknownCostItems: sold.reduce((t, s) => t + s.unknownCost, 0),
  };
}
