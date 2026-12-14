const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

test('admin and product scripts can load on the same page', () => {
    const adminScript = fs.readFileSync(
        path.join(__dirname, '..', 'public', 'admin.js'),
        'utf8'
    );
    const productScript = fs.readFileSync(
        path.join(__dirname, '..', 'public', 'products.js'),
        'utf8'
    );

    assert.doesNotThrow(() => new vm.Script(`${adminScript}\n${productScript}`));
});
