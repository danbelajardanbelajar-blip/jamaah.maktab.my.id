const params = new URLSearchParams(window.location.search);
const errorBanner = document.getElementById('login-error');
const noticeBanner = document.getElementById('login-notice');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const toggleButton = document.getElementById('toggle-password');

if (params.has('error')) {
  errorBanner.hidden = false;
  usernameInput.focus();
} else if (params.has('logged_out')) {
  noticeBanner.hidden = false;
}

if (params.has('error') || params.has('logged_out')) {
  window.history.replaceState(null, '', '/login');
}

toggleButton.addEventListener('click', () => {
  const show = passwordInput.type === 'password';
  passwordInput.type = show ? 'text' : 'password';
  toggleButton.setAttribute('aria-pressed', String(show));
  toggleButton.textContent = show ? 'Sembunyikan' : 'Tampilkan';
});
