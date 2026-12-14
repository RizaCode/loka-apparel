let currentAdmin = null;
let csrfToken = null;

const adminViewDetails = {
    dashboard: {
        title: 'Dashboard',
        subtitle: 'Ringkasan bisnis Loka Apparel'
    },
    products: {
        title: 'Manajemen Produk',
        subtitle: 'Kelola katalog, harga, dan stok produk'
    },
    orders: {
        title: 'Manajemen Pesanan',
        subtitle: 'Pantau pesanan, pelanggan, dan pembayaran'
    }
};

function showAdminView(viewName, updateHistory = false) {
    const selectedView = adminViewDetails[viewName] ? viewName : 'dashboard';

    document.querySelectorAll('[data-admin-view]').forEach(view => {
        view.hidden = view.dataset.adminView !== selectedView;
    });
    document.querySelectorAll('[data-admin-nav]').forEach(link => {
        const isActive = link.dataset.adminNav === selectedView;
        link.classList.toggle('active', isActive);
        if (isActive) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    });

    document.getElementById('pageTitle').textContent = adminViewDetails[selectedView].title;
    document.getElementById('pageSubtitle').textContent = adminViewDetails[selectedView].subtitle;
    document.title = `${adminViewDetails[selectedView].title} | Admin Loka Apparel`;

    if (updateHistory && window.location.hash !== `#${selectedView}`) {
        window.history.pushState({ view: selectedView }, '', `#${selectedView}`);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

const sidebarToggle = document.getElementById('sidebarToggle');
const sidebarOverlay = document.getElementById('sidebarOverlay');

function isMobileSidebar() {
    return window.matchMedia('(max-width: 768px)').matches;
}

function setSidebarOpen(isOpen) {
    const mobile = isMobileSidebar();
    document.body.classList.toggle('sidebar-open', mobile && isOpen);
    document.body.classList.toggle('sidebar-collapsed', !mobile && !isOpen);
    sidebarOverlay.hidden = !mobile || !isOpen;
    sidebarToggle.setAttribute('aria-expanded', String(isOpen));
    sidebarToggle.setAttribute('aria-label', isOpen ? 'Tutup menu' : 'Buka menu');
}

sidebarToggle.addEventListener('click', () => {
    setSidebarOpen(sidebarToggle.getAttribute('aria-expanded') !== 'true');
});
sidebarOverlay.addEventListener('click', () => setSidebarOpen(false));
window.addEventListener('resize', () => setSidebarOpen(!isMobileSidebar()));
window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && isMobileSidebar()) setSidebarOpen(false);
});
setSidebarOpen(!isMobileSidebar());

document.querySelectorAll('[data-admin-nav]').forEach(link => {
    link.addEventListener('click', event => {
        event.preventDefault();
        showAdminView(link.dataset.adminNav, true);
        if (isMobileSidebar()) setSidebarOpen(false);
    });
});

window.addEventListener('popstate', () => {
    showAdminView(window.location.hash.slice(1));
});

showAdminView(window.location.hash.slice(1));

async function getCsrfToken() {
    if (csrfToken) return csrfToken;
    const response = await fetch('/api/auth/csrf', {
        cache: 'no-store',
        credentials: 'same-origin'
    });
    const result = await response.json();
    if (!response.ok || !result.success || !result.csrfToken) {
        throw new Error(result.message || 'Gagal memuat token keamanan.');
    }
    csrfToken = result.csrfToken;
    return csrfToken;
}

// MEMERIKSA SESSION ADMIN
async function checkAdminSession() {
    try {
        const response = await fetch('/api/auth/me', {
            method: 'GET',
            cache: 'no-store',
            credentials: 'same-origin'
        });

        if (!response.ok) {
            window.location.replace('/login');
            return false;
        }

        const result = await response.json();

        if (!result.success || !result.admin) {
            window.location.replace('/login');
            return false;
        }

        currentAdmin = result.admin;
        csrfToken = result.csrfToken || null;

        document.getElementById('adminName').textContent = currentAdmin.name;
        document.getElementById('adminEmail').textContent = currentAdmin.email;

        return true;
    } catch (error) {
        console.error('Session check failed:', error);
        document.body.innerHTML = '<p>Gagal memverifikasi session. Silakan refresh halaman.</p>';
        return false;
    }
}

// LOGOUT ADMIN
async function logoutAdmin() {
    const button = document.getElementById('logoutBtn');
    button.disabled = true;
    button.textContent = 'Logging out...';

    try {
        const token = await getCsrfToken();
        const response = await fetch('/api/auth/logout', {
            method: 'POST',
            headers: { 'X-CSRF-Token': token },
            credentials: 'same-origin'
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Logout gagal.');
        }

        window.location.replace('/login');
    } catch (error) {
        alert(error.message);
        button.disabled = false;
        button.textContent = 'Logout';
    }
}

document.getElementById('logoutBtn').addEventListener('click', logoutAdmin);

const API_URL = '/api/orders';
let orders = [];
let currentOrder = null;

const statusFlow = {
    pending: ['processing', 'cancelled'],
    processing: ['shipped', 'cancelled'],
    shipped: ['completed'],
    completed: [],
    cancelled: []
};

const paymentStatusLabels = {
    unpaid: 'Belum dibayar',
    paid: 'Dibayar',
    partially_refunded: 'Refund sebagian',
    refunded: 'Refund penuh'
};

const formatRupiah = amount =>
    new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        maximumFractionDigits: 0
    }).format(Number(amount) || 0);

const formatDate = date => {
    if (!date) return '-';
    const parsed = new Date(date);
    return isNaN(parsed) ? '-' : parsed.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
};

const escapeHTML = value =>
    String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[char]);


async function apiRequest(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers || {});
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        headers.set('X-CSRF-Token', await getCsrfToken());
    }
    const response = await fetch(url, {
        ...options,
        headers,
        credentials: 'same-origin'
    });

    if (response.status === 401) {
        window.location.replace('/login');
        throw new Error('Session berakhir. Silakan login kembali.');
    }

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message || `HTTP Error ${response.status}`);
    }

    return result.data;
}


// MEMUAT DATA PESANAN
async function loadOrders() {
    const table = document.getElementById('ordersTable');
    table.innerHTML = '<tr><td colspan="7" class="empty">Memuat pesanan...</td></tr>';

    try {
        const data = await apiRequest(API_URL);
        orders = Array.isArray(data) ? data : [];
        renderOrders();
    } catch (error) {
        table.innerHTML = `<tr><td colspan="7" class="empty">${escapeHTML(error.message)}</td></tr>`;
    }
}

async function loadAnalytics() {
    try {
        const analytics = await apiRequest('/api/analytics');
        renderAnalytics(analytics);
    } catch (error) {
        document.getElementById('statsContainer').innerHTML =
            `<div class="stat-card">${escapeHTML(error.message)}</div>`;
        document.getElementById('salesChart').textContent = 'Grafik tidak tersedia.';
        document.getElementById('topProducts').innerHTML = '<li>Data tidak tersedia.</li>';
    }
}

function renderAnalytics(analytics) {
    const summary = analytics.summary || {};
    document.getElementById('statsContainer').innerHTML = `
        <div class="stat-card"><p>Total Pesanan</p><h3>${Number(summary.total_orders) || 0}</h3></div>
        <div class="stat-card"><p>Pesanan Bulan Ini</p><h3>${Number(summary.monthly_orders) || 0}</h3></div>
        <div class="stat-card"><p>Omzet Dibayar</p><h3>${formatRupiah(summary.paid_revenue)}</h3></div>
        <div class="stat-card"><p>Omzet Bulan Ini</p><h3>${formatRupiah(summary.monthly_paid_revenue)}</h3></div>
        <div class="stat-card"><p>Pesanan Menunggu</p><h3>${Number(summary.pending_orders) || 0}</h3></div>
        <div class="stat-card"><p>Produk Aktif</p><h3>${Number(summary.active_products) || 0}</h3></div>
    `;

    const currentDate = new Date();
    const monthlyData = new Map((analytics.monthlySales || []).map(month => [
        `${month.year}-${month.month}`,
        month
    ]));
    const months = Array.from({ length: 12 }, (_, index) => {
        const date = new Date(currentDate.getFullYear(), currentDate.getMonth() - 11 + index, 1);
        const key = `${date.getFullYear()}-${date.getMonth() + 1}`;
        return monthlyData.get(key) || {
            year: date.getFullYear(),
            month: date.getMonth() + 1,
            order_count: 0,
            paid_revenue: 0
        };
    });
    const maxRevenue = Math.max(1, ...months.map(month => Number(month.paid_revenue) || 0));
    document.getElementById('salesChart').innerHTML = months.length
        ? months.map(month => {
            const date = new Date(Number(month.year), Number(month.month) - 1, 1);
            const label = date.toLocaleDateString('id-ID', { month: 'short' });
            const revenue = Number(month.paid_revenue) || 0;
            const height = Math.max(3, Math.round((revenue / maxRevenue) * 100));
            return `<div class="sales-month" title="${escapeHTML(label)}: ${formatRupiah(revenue)}">
                <span>${formatRupiah(revenue)}</span>
                <div class="sales-bar" style="height:${height}%"></div>
                <span>${escapeHTML(label)} '${String(month.year).slice(-2)}</span>
            </div>`;
        }).join('')
        : 'Belum ada data penjualan.';

    const topProducts = analytics.topProducts || [];
    document.getElementById('topProducts').innerHTML = topProducts.length
        ? topProducts.map(product => `<li>
            <strong>${escapeHTML(product.product_name)}</strong>
            <small>${Number(product.units_sold) || 0} unit · ${formatRupiah(product.sales_amount)}</small>
        </li>`).join('')
        : '<li>Belum ada produk terjual.</li>';
}

// MENAMPILKAN DAFTAR PESANAN
function renderOrders() {
    const keyword = document.getElementById('searchOrder').value.toLowerCase().trim();
    const status = document.getElementById('filterStatus').value;
    const paymentStatus = document.getElementById('filterPayment').value;
    const table = document.getElementById('ordersTable');

    const filtered = orders.filter(order => {
        const searchText = [
            order.order_code,
            order.customer_name,
            order.customer_email,
            order.customer_phone,
            order.payment_reference
        ].join(' ').toLowerCase();

        return searchText.includes(keyword) &&
            (!status || order.status === status) &&
            (!paymentStatus || order.payment_status === paymentStatus);
    });

    if (!filtered.length) {
        table.innerHTML = '<tr><td colspan="7" class="empty">Tidak ada pesanan ditemukan.</td></tr>';
        return;
    }

    table.innerHTML = filtered.map(order => `
        <tr>
            <td><strong>${escapeHTML(order.order_code)}</strong></td>
            <td>${escapeHTML(order.customer_name || '-')}</td>
            <td>${formatRupiah(order.total_amount)}</td>
            <td>${formatDate(order.created_at)}</td>
            <td><span class="status ${escapeHTML(order.status)}">${escapeHTML(order.status)}</span></td>
            <td><span class="payment-status ${escapeHTML(order.payment_status)}">${escapeHTML(paymentStatusLabels[order.payment_status] || 'Belum dibayar')}</span></td>
            <td><button type="button" class="detail-btn" data-order-id="${Number(order.id)}">Detail</button></td>
        </tr>
    `).join('');
}

// MEMBUAT MODAL DETAIL
function createOrderModal() {
    if (document.getElementById('orderModal')) return;

    document.body.insertAdjacentHTML('beforeend', `
        <div id="orderModal" class="order-modal">
            <div class="order-modal-content">
                <button type="button" class="modal-close" id="closeOrderModal">&times;</button>
                <h2>Detail Pesanan</h2>
                <div id="orderDetailContent">Memuat detail...</div>
                <div id="statusControl"></div>
                <div id="paymentControl"></div>
                <div id="orderHistory"></div>
            </div>
        </div>
    `);

    document.getElementById('closeOrderModal').addEventListener('click', closeOrderModal);
    document.getElementById('orderModal').addEventListener('click', event => {
        if (event.target.id === 'orderModal') closeOrderModal();
    });
}

// MEMBUKA DETAIL PESANAN
async function viewOrder(id) {
    createOrderModal();

    const modal = document.getElementById('orderModal');
    const content = document.getElementById('orderDetailContent');
    const controls = document.getElementById('statusControl');

    modal.classList.add('show');
    content.innerHTML = '<p>Memuat detail pesanan...</p>';
    controls.innerHTML = '';

    try {
        const [order, history] = await Promise.all([
            apiRequest(`${API_URL}/${id}`),
            apiRequest(`${API_URL}/${id}/history`)
        ]);
        currentOrder = order;

        const items = order.items || [];
        const customerName = order.customer_name || order.customer?.name || '-';
        const customerEmail = order.customer_email || order.customer?.email || '-';
        const customerPhone = order.customer_phone || order.customer?.phone || '-';
        const customerAddress = order.customer_address || order.shipping_address || order.customer?.address || '-';

        content.innerHTML = `
            <div class="detail-group">
                <p><strong>Kode Pesanan:</strong> ${escapeHTML(order.order_code)}</p>
                <p><strong>Nama Customer:</strong> ${escapeHTML(customerName)}</p>
                <p><strong>Email:</strong> ${escapeHTML(customerEmail)}</p>
                <p><strong>No. Telepon:</strong> ${escapeHTML(customerPhone)}</p>
                <p><strong>Alamat:</strong> ${escapeHTML(customerAddress)}</p>
                <p><strong>Tanggal:</strong> ${formatDate(order.created_at)}</p>
                <p><strong>Status:</strong> <span class="status ${escapeHTML(order.status)}">${escapeHTML(order.status)}</span></p>
                <p><strong>Pembayaran:</strong> ${escapeHTML(paymentStatusLabels[order.payment_status] || 'Belum dibayar')} · ${escapeHTML(order.payment_method || 'bank_transfer')}</p>
                <p><strong>Referensi pembayaran:</strong> ${escapeHTML(order.payment_reference || '-')}</p>
                <p><strong>Total refund:</strong> ${formatRupiah(order.refunded_amount)}</p>
                <p><strong>Nilai pesanan setelah refund:</strong> ${formatRupiah(Math.max(0, Number(order.total_amount) - Number(order.refunded_amount || 0)))}</p>
            </div>
            <h3>Produk Pesanan</h3>
            <div class="detail-items">
                ${items.length ? items.map(item => `
                    <div class="detail-item">
                        <span>${escapeHTML(item.product_name || item.name || 'Produk')} x${Number(item.quantity) || 0}</span>
                        <strong>${formatRupiah(item.subtotal ?? (Number(item.price || item.unit_price || 0) * Number(item.quantity || 0)))}</strong>
                    </div>
                `).join('') : '<p>Informasi produk tidak tersedia.</p>'}
            </div>
            <h3 class="detail-total">Total: ${formatRupiah(order.total_amount)}</h3>
        `;

        const options = statusFlow[order.status] || [];

        controls.innerHTML = options.length ? `
            <div class="status-control">
                <label for="newOrderStatus">Ubah Status Pesanan</label>
                <select id="newOrderStatus">
                    <option value="">Pilih status baru</option>
                    ${options.map(status => `
                        <option value="${status}">${status.toUpperCase()}</option>
                    `).join('')}
                </select>
                <button type="button" id="saveOrderStatus">Simpan Perubahan</button>
            </div>
        ` : '<p class="final-status">Status pesanan sudah final.</p>';

        const paymentOptions = {
            unpaid: ['unpaid', 'paid'],
            paid: ['paid', 'partially_refunded', 'refunded'],
            partially_refunded: ['partially_refunded', 'refunded'],
            refunded: ['refunded']
        }[order.payment_status || 'unpaid'];
        document.getElementById('paymentControl').innerHTML = `
            <div class="status-control">
                <h3>Informasi Pembayaran</h3>
                <label for="paymentStatus">Status pembayaran</label>
                <select id="paymentStatus">
                    ${paymentOptions.map(status => `<option value="${status}" ${status === order.payment_status ? 'selected' : ''}>${paymentStatusLabels[status]}</option>`).join('')}
                </select>
                <label for="paymentMethod">Metode pembayaran</label>
                <select id="paymentMethod">
                    ${['bank_transfer', 'e_wallet', 'cash_on_delivery', 'other'].map(method => `<option value="${method}" ${method === order.payment_method ? 'selected' : ''}>${method}</option>`).join('')}
                </select>
                <label for="paymentReference">Nomor referensi (opsional)</label>
                <input id="paymentReference" maxlength="100" value="${escapeHTML(order.payment_reference || '')}">
                <label for="refundedAmount">Total refund kumulatif</label>
                <input id="refundedAmount" type="number" min="0" max="${Number(order.total_amount)}" step="0.01" value="${Number(order.refunded_amount) || 0}">
                <small>Untuk refund sebagian, isi total refund yang sudah diberikan hingga saat ini.</small>
                <button type="button" id="savePayment">Simpan Pembayaran</button>
            </div>`;
        document.getElementById('paymentStatus').addEventListener('change', event => {
            const refundInput = document.getElementById('refundedAmount');
            if (event.target.value === 'refunded') {
                refundInput.value = String(Number(order.total_amount) || 0);
            } else if (['unpaid', 'paid'].includes(event.target.value)) {
                refundInput.value = '0';
            }
        });

        document.getElementById('orderHistory').innerHTML = `
            <h3 class="history-heading">Riwayat Status</h3>
            ${(history || []).length ? `<ol class="status-history">${history.map(entry => `
                <li><strong>${escapeHTML(entry.previous_status)} → ${escapeHTML(entry.new_status)}</strong>
                    <small>${formatDate(entry.changed_at)} · ${escapeHTML(entry.changed_by_name || 'Admin')}</small>
                </li>`).join('')}</ol>` : '<p class="final-status">Belum ada perubahan status.</p>'}`;

        const saveButton = document.getElementById('saveOrderStatus');
        if (saveButton) {
            saveButton.addEventListener('click', () => {
                const newStatus = document.getElementById('newOrderStatus').value;
                if (!newStatus) {
                    alert('Silakan pilih status baru.');
                    return;
                }
                updateStatus(id, newStatus);
            });
        }
        document.getElementById('savePayment').addEventListener('click', () => {
            updatePayment(id);
        });
    } catch (error) {
        content.innerHTML = `<p class="error-message">${escapeHTML(error.message)}</p>`;
    }
}

// MENUTUP MODAL
function closeOrderModal() {
    document.getElementById('orderModal')?.classList.remove('show');
    currentOrder = null;
}

// MEMPERBARUI STATUS MELALUI API
async function updateStatus(id, status) {
    const button = document.getElementById('saveOrderStatus');
    if (button) {
        button.disabled = true;
        button.textContent = 'Menyimpan...';
    }

    try {
        await apiRequest(`${API_URL}/${id}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status })
        });

        alert('Status pesanan berhasil diperbarui.');
        closeOrderModal();
        await Promise.all([loadOrders(), loadAnalytics()]);
    } catch (error) {
        alert(error.message);
        if (button) {
            button.disabled = false;
            button.textContent = 'Simpan Perubahan';
        }
    }
}

async function updatePayment(id) {
    const button = document.getElementById('savePayment');
    button.disabled = true;
    try {
        await apiRequest(`${API_URL}/${id}/payment`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                payment_status: document.getElementById('paymentStatus').value,
                payment_method: document.getElementById('paymentMethod').value,
                payment_reference: document.getElementById('paymentReference').value.trim() || null,
                refunded_amount: Number(document.getElementById('refundedAmount').value)
            })
        });
        alert('Informasi pembayaran berhasil diperbarui.');
        await viewOrder(id);
        await Promise.all([loadOrders(), loadAnalytics()]);
    } catch (error) {
        alert(error.message);
    } finally {
        button.disabled = false;
    }
}

// EVENT LISTENER
document.getElementById('searchOrder').addEventListener('input', renderOrders);
document.getElementById('filterStatus').addEventListener('change', renderOrders);
document.getElementById('filterPayment').addEventListener('change', renderOrders);

document.getElementById('ordersTable').addEventListener('click', event => {
    const button = event.target.closest('[data-order-id]');
    if (button) viewOrder(Number(button.dataset.orderId));
});

// INISIALISASI DASHBOARD
async function initializeDashboard() {
    const authenticated = await checkAdminSession();

    if (!authenticated) return;

    await Promise.all([loadOrders(), loadAnalytics()]);
}

initializeDashboard();

// CEK SESSION KETIKA KEMBALI DARI CACHE BROWSER
window.addEventListener('pageshow', event => {
    if (event.persisted) {
        checkAdminSession();
    }
});
