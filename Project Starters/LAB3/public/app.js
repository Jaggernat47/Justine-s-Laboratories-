const form = document.getElementById('login-form');
const notice = document.querySelector('.notice');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  notice.className = 'notice';

  const email = form.elements.email.value.trim();
  const password = form.elements.password.value;

  if (!email.includes('@')) {
    notice.textContent = 'Please enter a valid email address.';
    notice.className = 'notice error';
    return;
  }
  if (password.length < 6) {
    notice.textContent = 'Password must be at least 6 characters.';
    notice.className = 'notice error';
    return;
  }

  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await response.json();

    if (!response.ok) {
      notice.textContent = data.error || 'Login failed.';
      notice.className = 'notice error';
      return;
    }

    sessionStorage.setItem('currentUser', JSON.stringify(data.user));
    window.location.href = data.redirectTo;
  } catch (error) {
    notice.textContent = 'Cannot reach the server. Is it running?';
    notice.className = 'notice error';
  }
});
