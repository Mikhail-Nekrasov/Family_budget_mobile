import test from 'node:test';
import assert from 'node:assert/strict';

test('period selectors have separate expense, income, transfer and generic titles in every language', async () => {
  for (const language of ['en', 'es', 'fi', 'fr', 'ru', 'vi']) {
    const { periods } = (await import('../src/i18n/' + language + '.ts'))[language];
    const titles = [periods.periodExpensesFor, periods.periodIncomeFor, periods.periodTransfersFor, periods.periodTitle];
    assert.ok(titles.every(title => title.trim().length > 0), language);
    assert.equal(new Set(titles).size, 4, language);
    if (language === 'ru') assert.deepEqual(titles, ['Период расходов', 'Период доходов', 'Период переводов', 'Период']);
  }
});
