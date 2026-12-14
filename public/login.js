const loginForm = document.getElementById('loginForm');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const togglePassword = document.getElementById('togglePassword');
const loginButton = document.getElementById('loginButton');
const buttonText = document.getElementById('buttonText');
const message = document.getElementById('message');

// TOGGLE PASSWORD VISIBILITY
togglePassword.addEventListener('click', () => {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    togglePassword.textContent = isPassword ? 'Hide' : 'Show';
});

// LOGIN REQUEST
loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || !password) {
        showMessage('Email dan password wajib diisi.');
        return;
    }

    loginButton.disabled = true;
    buttonText.textContent = 'Signing in...';
    message.textContent = '';
    message.className = 'message';

    try {
        const csrfResponse = await fetch('/api/auth/csrf', {
            cache: 'no-store',
            credentials: 'same-origin'
        });
        const csrfResult = await csrfResponse.json();
        if (!csrfResponse.ok || !csrfResult.success) {
            throw new Error(csrfResult.message || 'Gagal memuat token keamanan.');
        }

        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRF-Token': csrfResult.csrfToken
            },
            credentials: 'same-origin',
            body: JSON.stringify({ email, password })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'Login gagal.');
        }

        message.className = 'message success';
        showMessage('Login berhasil. Mengalihkan...');

        window.location.replace('/admin');
    } catch (error) {
        showMessage(error.message || 'Terjadi kesalahan server.');
    } finally {
        loginButton.disabled = false;
        buttonText.textContent = 'Sign In';
    }
});

function showMessage(text) {
    message.textContent = text;
}
