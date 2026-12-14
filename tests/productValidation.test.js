const test = require('node:test');
const assert = require('node:assert/strict');
const { validateProductInput } = require('../src/utils/productValidation');

const validProduct = {
    name: 'Linen Shirt',
    category: 'Atasan',
    description: 'Lightweight shirt',
    price: 289000,
    stock: 12,
    image_url: 'https://example.com/shirt.jpg'
};

test('accepts valid product details and normalizes whitespace', () => {
    const result = validateProductInput({ ...validProduct, name: ' Linen Shirt ' });
    assert.equal(result.error, undefined);
    assert.equal(result.value.name, 'Linen Shirt');
});

test('rejects unsafe image protocols and invalid inventory values', () => {
    assert.match(
        validateProductInput({ ...validProduct, image_url: 'javascript:alert(1)' }).error,
        /HTTP atau HTTPS/
    );
    assert.match(
        validateProductInput({ ...validProduct, stock: -1 }).error,
        /Stok/
    );
});

test('rejects prices beyond database precision', () => {
    assert.match(
        validateProductInput({ ...validProduct, price: 1.005 }).error,
        /dua desimal/
    );
});
