
async function doLogin() {
    const usernameInput = document.getElementById('username');
    const passwordInput = document.getElementById('password');
    const error = document.getElementById('error');
    const button = document.getElementById('loginButton');

    if (!usernameInput || !passwordInput || !error || !button) {
        console.error('Login elements not found.');
        return;
    }

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    error.textContent = '';

    if (!username || !password) {
        error.textContent = 'Please enter your username and password.';
        return;
    }

    button.disabled = true;
    button.textContent = 'PLEASE WAIT...';

    try {
        const response = await fetch('/api/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ username, password })
        });

        const result = await response.json();

        if (!response.ok) {
            error.textContent =
                result.error || 'Invalid username or password.';
            return;
        }

        window.location.href = '/hso.html';

    } catch (err) {
        console.error('Login error:', err);
        error.textContent =
            'Cannot connect to server. Please try again.';
    } finally {
        button.disabled = false;
        button.textContent = 'SIGN IN  →';
    }
}

window.doLogin = doLogin;
