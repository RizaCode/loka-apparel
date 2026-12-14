(() => {
/* ==============================
   PRODUCT MANAGEMENT
============================== */
const PRODUCT_API = '/api/products';
let productData = [];
let editingProductId = null;
let productCsrfToken = null;

// DOM ELEMENTS
const productsTable = document.getElementById('productsTable');
const searchProduct = document.getElementById('searchProduct');
const filterCategory = document.getElementById('filterCategory');
const addProductBtn = document.getElementById('addProductBtn');

// FORMAT RUPIAH
function formatRupiah(value) {
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        maximumFractionDigits: 0
    }).format(value);
}

// MENCEGAH HTML INJECTION
function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    })[char]);
}

// VALIDASI URL GAMBAR
function safeImageURL(url) {
    try {
        const parsed = new URL(url, window.location.origin);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return escapeHTML(parsed.href);
        }
    } catch (error) {}
    return '';
}

// REQUEST API
async function productRequest(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers({
        'Content-Type': 'application/json',
        ...options.headers
    });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        if (!productCsrfToken) {
            const tokenResponse = await fetch('/api/auth/csrf', {
                cache: 'no-store',
                credentials: 'same-origin'
            });
            const tokenResult = await tokenResponse.json();
            if (!tokenResponse.ok || !tokenResult.success) {
                throw new Error(tokenResult.message || 'Gagal memuat token keamanan.');
            }
            productCsrfToken = tokenResult.csrfToken;
        }
        headers.set('X-CSRF-Token', productCsrfToken);
    }

    const response = await fetch(url, {
        ...options,
        credentials: 'same-origin',
        headers
    });

    const result = await response.json();

    if (response.status === 401) {
        window.location.href = '/login';
        throw new Error('Sesi admin berakhir. Silakan login kembali.');
    }

    if (!response.ok || result.success === false) {
        throw new Error(result.message || 'Permintaan gagal.');
    }

    return result;
}

// AMBIL DATA PRODUK
async function loadProducts() {
    productsTable.innerHTML = `
        <tr><td colspan="6" class="empty">Memuat produk...</td></tr>
    `;

    try {
        const result = await productRequest(PRODUCT_API);
        productData = result.data || [];
        renderProducts();
    } catch (error) {
        productsTable.innerHTML = `
            <tr><td colspan="6" class="empty">${escapeHTML(error.message)}</td></tr>
        `;
    }
}

// TAMPILKAN PRODUK
function renderProducts() {
    const keyword = searchProduct.value.toLowerCase().trim();
    const category = filterCategory.value;

    const filtered = productData.filter(product => {
        const matchName = product.name.toLowerCase().includes(keyword);
        const matchCategory = !category || product.category === category;
        return matchName && matchCategory;
    });

    if (filtered.length === 0) {
        productsTable.innerHTML = `
            <tr><td colspan="6" class="empty">Produk tidak ditemukan.</td></tr>
        `;
        return;
    }

    productsTable.innerHTML = filtered.map(product => {
        const image = safeImageURL(product.img);

        return `
            <tr>
                <td>
                    ${image
                        ? `<img src="${image}" class="product-image" alt="${escapeHTML(product.name)}" loading="lazy">`
                        : '<span class="empty">Tidak ada gambar</span>'}
                </td>
                <td>${escapeHTML(product.name)}</td>
                <td>${escapeHTML(product.category)}</td>
                <td>${formatRupiah(product.price)}</td>
                <td class="product-stock">${Number(product.stock)}</td>
                <td>
                    <div class="product-actions">
                        <button type="button" class="edit-product-btn" data-id="${Number(product.id)}">Edit</button>
                        <button type="button" class="delete-product-btn" data-id="${Number(product.id)}">Hapus</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

// BUAT MODAL FORM
function createProductModal() {
    if (document.getElementById('productModal')) return;

    document.body.insertAdjacentHTML('beforeend', `
        <div id="productModal" class="modal-overlay" style="display:none;">
            <div class="modal-content">
                <h2 id="productModalTitle">Tambah Produk</h2>
                <form id="productForm">
                    <label>Nama Produk</label>
                    <input type="text" id="productName" maxlength="150" required>

                    <label>Kategori</label>
                    <select id="productCategory" required>
                        <option value="">Pilih Kategori</option>
                        <option value="Atasan">Atasan</option>
                        <option value="Pria">Pria</option>
                        <option value="Wanita">Wanita</option>
                        <option value="Aksesoris">Aksesoris</option>
                    </select>

                    <label>Deskripsi</label>
                    <textarea id="productDescription" rows="3"></textarea>

                    <label>Harga</label>
                    <input type="number" id="productPrice" min="0" step="1" required>

                    <label>Stok</label>
                    <input type="number" id="productStock" min="0" step="1" required>

                    <label>URL Gambar</label>
                    <input type="url" id="productImage" placeholder="https://contoh.com/gambar.jpg">

                    <div class="product-modal-actions">
                        <button type="submit" id="saveProductBtn">Simpan</button>
                        <button type="button" id="cancelProductBtn">Batal</button>
                    </div>
                </form>
            </div>
        </div>
    `);

    document.getElementById('cancelProductBtn').addEventListener('click', closeProductModal);
    document.getElementById('productForm').addEventListener('submit', saveProduct);
}

// BUKA MODAL
function openProductModal(product = null) {
    createProductModal();
    editingProductId = product ? product.id : null;

    document.getElementById('productModalTitle').textContent =
        product ? 'Edit Produk' : 'Tambah Produk';

    document.getElementById('productName').value = product?.name || '';
    document.getElementById('productCategory').value = product?.category || '';
    document.getElementById('productDescription').value = product?.description || '';
    document.getElementById('productPrice').value = product?.price ?? '';
    document.getElementById('productStock').value = product?.stock ?? '';
    document.getElementById('productImage').value = product?.img || '';

    document.getElementById('productModal').style.display = 'flex';
}

// TUTUP MODAL
function closeProductModal() {
    const modal = document.getElementById('productModal');
    if (modal) modal.style.display = 'none';
    editingProductId = null;
}

// TAMBAH / EDIT PRODUK
async function saveProduct(event) {
    event.preventDefault();

    const name = document.getElementById('productName').value.trim();
    const category = document.getElementById('productCategory').value;
    const description = document.getElementById('productDescription').value.trim();
    const price = Number(document.getElementById('productPrice').value);
    const stock = Number(document.getElementById('productStock').value);
    const image_url = document.getElementById('productImage').value.trim();

    if (!name || !category || !Number.isFinite(price) || price < 0 ||
        !Number.isInteger(stock) || stock < 0) {
        alert('Periksa kembali data produk.');
        return;
    }

    const saveButton = document.getElementById('saveProductBtn');
    saveButton.disabled = true;
    saveButton.textContent = 'Menyimpan...';

    try {
        const payload = { name, category, description, price, stock, image_url };
        const url = editingProductId
            ? `${PRODUCT_API}/${editingProductId}`
            : PRODUCT_API;

        await productRequest(url, {
            method: editingProductId ? 'PUT' : 'POST',
            body: JSON.stringify(payload)
        });

        alert(editingProductId
            ? 'Produk berhasil diperbarui.'
            : 'Produk berhasil ditambahkan.');

        closeProductModal();
        await loadProducts();
        await loadAnalytics();
    } catch (error) {
        alert(error.message);
    } finally {
        saveButton.disabled = false;
        saveButton.textContent = 'Simpan';
    }
}

// HAPUS PRODUK
async function deleteProduct(id) {
    const product = productData.find(item => item.id === id);
    if (!product) return;

    if (!confirm(`Yakin ingin menghapus produk "${product.name}"?`)) return;

    try {
        await productRequest(`${PRODUCT_API}/${id}`, {
            method: 'DELETE'
        });

        alert('Produk berhasil dihapus.');
        await loadProducts();
        await loadAnalytics();
    } catch (error) {
        alert(error.message);
    }
}

// EVENT LISTENERS
searchProduct.addEventListener('input', renderProducts);
filterCategory.addEventListener('change', renderProducts);

addProductBtn.addEventListener('click', () => {
    openProductModal();
});

productsTable.addEventListener('click', event => {
    const editButton = event.target.closest('.edit-product-btn');
    const deleteButton = event.target.closest('.delete-product-btn');

    if (editButton) {
        const id = Number(editButton.dataset.id);
        const product = productData.find(item => item.id === id);
        if (product) openProductModal(product);
    }

    if (deleteButton) {
        deleteProduct(Number(deleteButton.dataset.id));
    }
});

// INISIALISASI
loadProducts();
})();
