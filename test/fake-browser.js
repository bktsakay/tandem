// Test için sahte tarayıcı: kendisine verilen bağımsız değişkenleri bir dosyaya yazar.
require('fs').writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)));
