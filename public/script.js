// 1. PRODUCT DATA
let products = [];

// 2. DOM ELEMENTS
const grid = document.getElementById('productGrid');
const searchInput = document.getElementById('search');
const categoryFilter = document.getElementById('categoryFilter');
const sortSelect = document.getElementById('sort');
const cartOverlay = document.getElementById('cartOverlay');
const checkoutModal = document.getElementById('checkoutModal');
const checkoutForm = document.getElementById('checkoutForm');
const cartItemsElement = document.getElementById('cartItems');
const toastElement = document.getElementById('toast');
let checkoutIdempotencyKey = null;
let checkoutIdempotencyPayload = null;

// 3. CART STORAGE
function loadCart() {
    try {
        const stored = JSON.parse(localStorage.getItem('lokaCart') || '[]');
        if (!Array.isArray(stored)) return [];
        return stored.filter(item =>
            products.some(product => product.id === Number(item.id)) &&
            Number.isInteger(Number(item.qty)) &&
            Number(item.qty) > 0
        ).map(item => ({ id: Number(item.id), qty: Number(item.qty) }));
    } catch {
        return [];
    }
}

let cart = loadCart();

// 4. HELPER FUNCTIONS
const format = number => 'Rp' + Number(number).toLocaleString('id-ID');
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
})[char]);

function safeImageURL(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
        const url = new URL(value, window.location.origin);
        return ['http:', 'https:'].includes(url.protocol) ? escapeHTML(url.href) : '';
    } catch {
        return '';
    }
}

function showToast(message) {
    toastElement.textContent = message;
    toastElement.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toastElement.classList.remove('show'), 2200);
}

function saveCart() {
    localStorage.setItem('lokaCart', JSON.stringify(cart));
    renderCart();
}

// 5. PRODUCT RENDERING
function renderProducts() {
    const query = searchInput.value.trim().toLowerCase();
    const category = categoryFilter.value;
    const sort = sortSelect.value;

    let list = products.filter(product =>
        (category === 'Semua' || product.category === category) &&
        (product.name.toLowerCase().includes(query) || product.category.toLowerCase().includes(query))
    );

    if (sort === 'low') list.sort((a, b) => a.price - b.price);
    if (sort === 'high') list.sort((a, b) => b.price - a.price);

    grid.innerHTML = list.length ? list.map(product => {
        const image = safeImageURL(product.img);
        const name = escapeHTML(product.name);
        const categoryName = escapeHTML(product.category);
        const id = Number(product.id);
        return `
        <article class="product-card">
            <div class="product-image">
                <img${image ? ` src="${image}"` : ''} alt="${name}" loading="lazy">
                <button class="add-btn" type="button" data-add="${id}" aria-label="Tambah ${name} ke keranjang">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>
                </button>
            </div>
            <div class="product-info">
                <div>
                    <div class="product-name">${name}</div>
                    <div class="product-category">${categoryName}</div>
                </div>
                <div class="product-price">${format(product.price)}</div>
            </div>
        </article>
    `;
    }).join('') : '<div class="empty">Produk tidak ditemukan</div>';
}

// 6. Mengambil Data API
async function loadProducts() {
    try {
        const response = await fetch('/api/products');
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.data)) {
            throw new Error(result.message || 'Gagal mengambil produk');
        }
        products = result.data.map(product => ({
            ...product,
            id: Number(product.id),
            price: Number(product.price)
        }));
        cart = loadCart();
        renderProducts();
        renderCart();
        console.log('Produk berhasil dimuat:', products.length);
    } catch (error) {
        console.error('Product API error:', error.message);
        grid.innerHTML = `
            <div class="empty">
                Gagal memuat produk. Silakan coba kembali.
                <button class="outline-btn" onclick="loadProducts()">Coba Lagi</button>
            </div>
        `;
    }
}

// 7. ADD PRODUCT TO CART
function addToCart(id) {
    const item = cart.find(product => product.id === id);
    if (item) {
        item.qty++;
    } else {
        cart.push({ id, qty: 1 });
    }
    saveCart();
    showToast('Produk ditambahkan ke keranjang');
}

// 8. RENDER CART
function renderCart() {
    const items = cart.map(item => {
        const product = products.find(product => product.id === item.id);
        return product ? { ...product, qty: item.qty } : null;
    }).filter(Boolean);

    const count = items.reduce((total, item) => total + item.qty, 0);
    const subtotal = items.reduce((total, item) => total + item.price * item.qty, 0);

    document.querySelector('.cart-count').textContent = count;
    document.getElementById('subtotal').textContent = format(subtotal);

    cartItemsElement.innerHTML = items.length ? items.map(item => {
        const image = safeImageURL(item.img);
        const name = escapeHTML(item.name);
        const id = Number(item.id);
        return `
        <div class="cart-item">
            <img${image ? ` src="${image}"` : ''} alt="${name}">
            <div>
                <div class="cart-item-name">${name}</div>
                <div class="cart-item-price">${format(item.price)}</div>
                <div class="qty">
                    <button type="button" data-qty="${id}" data-change="-1" aria-label="Kurangi jumlah">−</button>
                    <span>${item.qty}</span>
                    <button type="button" data-qty="${id}" data-change="1" aria-label="Tambah jumlah">+</button>
                </div>
            </div>
            <button class="remove-btn" type="button" data-remove="${id}" aria-label="Hapus ${name}">×</button>
        </div>
    `;
    }).join('') : '<div class="cart-empty">Keranjangmu masih kosong</div>';

    updateSummary(items, subtotal);
}

// 9. UPDATE QUANTITY & REMOVE PRODUCT
function changeQty(id, change) {
    const item = cart.find(product => product.id === id);
    if (!item) return;

    item.qty += change;
    if (item.qty <= 0) {
        cart = cart.filter(product => product.id !== id);
    }
    saveCart();
}

function removeItem(id) {
    cart = cart.filter(product => product.id !== id);
    saveCart();
    showToast('Produk dihapus dari keranjang');
}

// 10. CHECKOUT SUMMARY
function updateSummary(items, total) {
    document.getElementById('summaryItems').innerHTML = items.length
        ? items.map(item => `
            <div class="summary-line">
                <span>${escapeHTML(item.name)} × ${item.qty}</span>
                <span>${format(item.price * item.qty)}</span>
            </div>
        `).join('')
        : '<div class="summary-line">Belum ada produk</div>';

    document.getElementById('summaryTotal').textContent = format(total);
}

const paymentMethodLabels = {
    bank_transfer: 'Transfer Bank',
    e_wallet: 'Dompet Digital',
    cash_on_delivery: 'Bayar di Tempat'
};

function updatePaymentMethodSummary() {
    const selected = checkoutForm.querySelector('input[name="payment_method"]:checked');
    document.getElementById('paymentMethodSummary').textContent =
        paymentMethodLabels[selected?.value] || paymentMethodLabels.bank_transfer;
}

function createCheckoutIdempotencyKey() {
    if (!window.crypto?.getRandomValues) {
        throw new Error('Browser tidak mendukung keamanan checkout. Perbarui browser Anda.');
    }
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

checkoutForm.querySelectorAll('input[name="payment_method"]').forEach(input => {
    input.addEventListener('change', updatePaymentMethodSummary);
});
updatePaymentMethodSummary();

// 11. NAVIGATION MENU
const menuBtn = document.getElementById('menuBtn');
const navLinks = document.getElementById('navLinks');

menuBtn.addEventListener('click', () => {
    const isOpen = navLinks.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', isOpen);
    menuBtn.setAttribute('aria-label', isOpen ? 'Tutup menu' : 'Buka menu');
});

navLinks.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => {
        navLinks.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
        menuBtn.setAttribute('aria-label', 'Buka menu');
    });
});

// 12. SEARCH & FILTER EVENTS
searchInput.addEventListener('input', renderProducts);
categoryFilter.addEventListener('change', renderProducts);
sortSelect.addEventListener('change', renderProducts);

document.getElementById('searchTrigger').addEventListener('click', () => {
    document.getElementById('shop').scrollIntoView({ behavior: 'smooth' });
    searchInput.focus({ preventScroll: true });
});

document.querySelectorAll('[data-category-link]').forEach(link => {
    link.addEventListener('click', () => {
        categoryFilter.value = link.dataset.categoryLink;
        renderProducts();
    });
});

// 13. PRODUCT GRID EVENTS
grid.addEventListener('click', event => {
    const button = event.target.closest('[data-add]');
    if (button) addToCart(Number(button.dataset.add));
});

// 14. CART EVENTS
document.querySelector('.cart-trigger').addEventListener('click', () => {
    cartOverlay.classList.add('open');
});

document.querySelector('.close-cart').addEventListener('click', () => {
    cartOverlay.classList.remove('open');
});

cartOverlay.addEventListener('click', event => {
    if (event.target === cartOverlay) cartOverlay.classList.remove('open');
});

cartItemsElement.addEventListener('click', event => {
    const quantityButton = event.target.closest('[data-qty]');
    const removeButton = event.target.closest('[data-remove]');

    if (quantityButton) {
        changeQty(Number(quantityButton.dataset.qty), Number(quantityButton.dataset.change));
    }

    if (removeButton) {
        removeItem(Number(removeButton.dataset.remove));
    }
});

// 15. CHECKOUT EVENTS
document.getElementById('checkoutBtn').addEventListener('click', () => {
    if (!cart.length) {
        showToast('Keranjang masih kosong');
        return;
    }
    cartOverlay.classList.remove('open');
    checkoutModal.classList.add('open');
});

document.querySelector('.close-checkout').addEventListener('click', () => {
    checkoutModal.classList.remove('open');
});

checkoutModal.addEventListener('click', event => {
    if (event.target === checkoutModal) checkoutModal.classList.remove('open');
});

document.getElementById('checkoutForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!cart.length) {
        showToast('Keranjang masih kosong');
        checkoutModal.classList.remove('open');
        return;
    }
    const form = event.currentTarget;
    const button = form.querySelector('[type="submit"]');
    const originalText = button.textContent;
    const formData = new FormData(form);
    const orderData = {
        customer: {
            name: String(formData.get('name') || '').trim(),
            phone: String(formData.get('phone') || '').trim(),
            email: String(formData.get('email') || '').trim(),
            address: String(formData.get('address') || '').trim()
        },
        payment_method: String(formData.get('payment_method') || 'bank_transfer'),
        items: cart.map(item => ({
            product_id: Number(item.id),
            quantity: Number(item.qty)
        }))
    };
    const requestBody = JSON.stringify(orderData);
    try {
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = 'Memproses pesanan...';
        const csrfResponse = await fetch('/api/auth/csrf', {
            cache: 'no-store',
            credentials: 'same-origin'
        });
        const csrfResult = await csrfResponse.json();
        if (!csrfResponse.ok || !csrfResult.success) {
            throw new Error(csrfResult.message || 'Gagal memuat token keamanan.');
        }
        if (!checkoutIdempotencyKey || checkoutIdempotencyPayload !== requestBody) {
            checkoutIdempotencyKey = createCheckoutIdempotencyKey();
            checkoutIdempotencyPayload = requestBody;
        }
        const response = await fetch('/api/orders', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRF-Token': csrfResult.csrfToken,
                'Idempotency-Key': checkoutIdempotencyKey
            },
            credentials: 'same-origin',
            body: requestBody
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Pesanan gagal dibuat');
        }
        cart = [];
        checkoutIdempotencyKey = null;
        checkoutIdempotencyPayload = null;
        saveCart();
        form.reset();
        updatePaymentMethodSummary();
        checkoutModal.classList.remove('open');
        showToast(`Pesanan ${result.data.order_code} berhasil dibuat!`);
        console.log('Order berhasil:', result.data);
    } catch (error) {
        console.error('Checkout error:', error.message);
        showToast(error.message);
    } finally {
        button.disabled = false;
        button.textContent = originalText;
    }
});


// 16. KEYBOARD & COPYRIGHT
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        navLinks.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
        cartOverlay.classList.remove('open');
        checkoutModal.classList.remove('open');
    }
});

document.getElementById('year').textContent = new Date().getFullYear();

// 17. INITIALIZE WEBSITE
loadProducts();