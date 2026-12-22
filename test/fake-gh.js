// Test için sahte GitHub CLI: `gh pr view --json ...` için sabit bir PR döndürür.
console.log(JSON.stringify({ number: 12, title: 'Deneme PR', state: 'OPEN', url: 'https://github.com/ornek/depo/pull/12', isDraft: false, statusCheckRollup: [{ conclusion: 'SUCCESS' }, { status: 'IN_PROGRESS' }] }));
