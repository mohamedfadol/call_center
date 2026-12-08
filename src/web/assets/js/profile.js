const API_URL = '/api/profile';
const TOKEN_KEY = 'bevatel_token';

const elements = {
    loading: document.getElementById('profile-loading'),
    container: document.getElementById('profile-container'),
    error: document.getElementById('profile-error'),
    profileForm: document.getElementById('profile-form',),
    passwordForm: document.getElementById('password-form',),
    name: document.getElementById('profile-name',),
    email: document.getElementById('profile-email',),
    role: document.getElementById('profile-role',),
    status: document.getElementById('profile-status',),
    userId: document.getElementById('profile-user-id',),
    organizationId: document.getElementById('profile-organization-id',),
    createdAt: document.getElementById('profile-created-at',),
    currentPassword: document.getElementById('current-password',),
    newPassword: document.getElementById('new-password',),
    newPasswordConfirmation: document.getElementById('new-password-confirmation',),
    saveProfileButton: document.getElementById('save-profile-button',),
    updatePasswordButton: document.getElementById('update-password-button',),
    nameError: document.getElementById('name-error',),
    emailError: document.getElementById('email-error',),
    passwordError: document.getElementById('password-error',), 
};
 
function getToken() {
    return localStorage.getItem(TOKEN_KEY,);
}

function getAuthHost() {
    try {
        if (window.parent !== window && window.parent.__bevatelPersistentShell) {
            return window.parent;
        }
    } catch (_) {}
    return window;
}

function redirectToLogin() {
    getAuthHost().location.replace('/login');
}

function clearAuthentication() {
    for (const key of ['bevatel_token', 'bevatel_email', 'bevatel_user', 'bevatel_user_id', 'user', 'auth_user']) {
        localStorage.removeItem(key);
    }
    const store = getAuthHost().__bvSidebarPermissionStore;
    if (store) Object.assign(store, { token: null, data: null, until: 0, pending: null });
}

async function profileApiRequest(url, options = {}) {
    const token = getToken();
    if (!token) {
        clearAuthentication();
        redirectToLogin();
        throw new Error('Authentication required.');
    }

    const headers = {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...options.headers,
    };

    if (options.body !== undefined && !('Content-Type' in headers)) {
        headers['Content-Type'] = 'application/json';
    }
    let response;
    try {
        response = await fetch(url, {
            ...options,
            headers,
        });
    } catch (error) {
        showToast('Unable to connect to server.', 'error');
        error.toastShown = true;
        throw error;
    }

    const result = await response.json().catch(() => null);
    if (response.status === 401) {
        if (getToken() === token) {
            clearAuthentication();
            redirectToLogin();
        }
        const error = new Error('Your session has expired.');
        error.status = 401;
        error.toastShown = true;
        throw error;
    }

    if (!response.ok || result?.success === false) {
        if (result) {
            window.BevatelToast?.apiError(result);
        } else {
            showToast(`Request failed (${response.status}).`, 'error');
        }
        const error = new Error(result?.message || `Request failed (${response.status})`);
        error.status = response.status;
        error.data = result;
        error.toastShown = true;
        throw error;
    }

    return result;
}

async function loadProfile() {
    showLoading();
    try { 
        const result = await profileApiRequest(API_URL);
        const profile = result?.data;
        if (!profile) {
            throw new Error('Profile data was not returned by the server.',);
        }
        renderProfile(profile,);
        elements.loading.classList.add('hidden',);
        elements.container.classList.remove('hidden',);
    } catch (error) {
        elements.loading.classList.add('hidden',);
        showPageError(error.message ??'Unable to load profile.',);
    }
}

function renderProfile(profile,) 
{
    elements.name.value = profile.name ?? '';
    elements.email.value = profile.email ?? '';
    elements.role.value = formatValue(profile.role,);
    elements.status.value = formatValue(profile.status,);
    elements.userId.textContent = profile.id ?? '-';
    elements.organizationId.textContent = profile.organizationId ?? '-';
    elements.createdAt.textContent = formatDate(profile.createdAt,);
}


async function handleProfileSubmit(event,) {
    event.preventDefault();
    clearProfileErrors();
    const name = elements.name.value.trim();
    const email = elements.email.value.trim().toLowerCase();
    if (name.length < 2) {
        const message = 'Name must contain at least 2 characters.';
        elements.nameError.textContent = message;
        showToast(message, 'error');
        return;
    }

    if (!email) {
        const message = 'Email is required.';
        elements.emailError.textContent = message;
        showToast(message, 'error');
        return;
    }
    setButtonLoading(elements.saveProfileButton,true,'Saving...',);
    try {
        const result = await profileApiRequest(API_URL, {
            method: 'PATCH',
            body: JSON.stringify({
                name,
                email,
            }),
        });

        if (result?.data) {
            renderProfile(result.data,);
        }
        localStorage.setItem('bevatel_email',email,);
        showToast(result?.message ??'Profile updated successfully.','success',);
    } catch (error) {
        handleValidationErrors(error);
        if (!error.toastShown) {
            showToast(error.message ?? 'Unable to update profile.', 'error');
        }
    } finally {
        setButtonLoading(elements.saveProfileButton,false,'Save Changes',);
    }
}

async function handlePasswordSubmit(event,) {
    event.preventDefault();
    hidePasswordError();
    const currentPassword = elements.currentPassword.value;
    const newPassword = elements.newPassword.value;
    const newPasswordConfirmation = elements.newPasswordConfirmation.value;

    if (newPassword.length < 8) {
        const message = 'New password must contain at least 8 characters.';
        showPasswordError(message);
        showToast(message, 'error');
        return;
    }

    if (newPassword !== newPasswordConfirmation) {
        showPasswordError('New password confirmation does not match.',);
        return;
    }

    if (currentPassword === newPassword) {
        showPasswordError('New password must be different from the current password.',);
        return;
    }
    setButtonLoading(elements.updatePasswordButton,true,'Updating...',);

    try { 

        const result = await profileApiRequest(`${API_URL}/password`, {
            method: 'PATCH',
            body: JSON.stringify({
                currentPassword,
                newPassword,
                newPasswordConfirmation,
            }),
        });

        elements.passwordForm.reset();
        showToast(result?.message ??'Password updated successfully.','success',);
    } catch (error) {
        const message = getFirstValidationMessage(error) ?? error.message ?? 'Unable to update password.';
        showPasswordError(message);
        if (!error.toastShown) {
            showToast(message, 'error');
        }
    } finally {
        setButtonLoading(elements.updatePasswordButton,false,'Update Password',);
    }
}

function handleValidationErrors(error) {
    const issues = error?.data?.errors;
    if (Array.isArray(issues)) {
        for (const issue of issues) {
            const field = issue?.path?.[0];
            if (field === 'name') {
                elements.nameError.textContent = issue.message ?? '';
            }
            if (field === 'email') {
                elements.emailError.textContent = issue.message ?? '';
            }
        }
        return;
    }

    if (issues?.fieldErrors) {
        elements.nameError.textContent = issues.fieldErrors.name?.[0] ?? '';
        elements.emailError.textContent = issues.fieldErrors.email?.[0] ?? '';
    }
}

function getFirstValidationMessage(error) {
    const issues = error?.data?.errors;
    if (Array.isArray(issues)) {
        return issues[0]?.message ?? null;
    }
    if (issues?.fieldErrors) {
        const messages = Object.values(issues.fieldErrors).flat();
        return messages[0] ?? issues.formErrors?.[0] ?? null;
    }
    return null;
}

function clearProfileErrors() 
{
    elements.nameError.textContent = '';
    elements.emailError.textContent = '';
}

function showLoading() 
{
    elements.error.classList.add('hidden',);
    elements.container.classList.add('hidden',);
    elements.loading.classList.remove('hidden',);
}

function showPageError(message,) {
    elements.error.textContent = message;
    elements.error.classList.remove('hidden',);
}

function showPasswordError(message,) 
{
    elements.passwordError.textContent = message;
    elements.passwordError.classList.remove('hidden',);
}

function hidePasswordError() 
{
    elements.passwordError.textContent = '';
    elements.passwordError.classList.add('hidden',);
}

function setButtonLoading(button,loading,text,) 
{
    button.disabled = loading;
    button.textContent = text;
}

function showToast(message, type = 'success') {
    const toast = window.BevatelToast;
    if (toast && typeof toast[type] === 'function') {
        toast[type](message);
    } else {
        console.error(`[${type}] ${message}`);
    }
}

function formatValue(value,) {

    if (!value) { return '-'; }
    return String(value,)
        .replaceAll('_',' ',)
        .toLowerCase()
        .replace(/\b\w/g,character => character.toUpperCase(),);
}


function formatDate(value) 
{
    if (!value) {return '-';}
    const date = new Date(value);
    if (Number.isNaN(date.getTime(),)) {
        return '-';
    }

    return new Intl.DateTimeFormat(
        undefined,
        {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        },
    ).format(date);
}

function initializeEvents() {
    elements.profileForm.addEventListener('submit',handleProfileSubmit,);
    elements.passwordForm.addEventListener('submit',handlePasswordSubmit,);
}

async function initialize()
{
    if (!getToken()) {
        clearAuthentication();
        redirectToLogin();
        return;
    }
    initializeEvents();
    await loadProfile();
}


initialize();