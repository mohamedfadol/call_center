
(() => {
    'use strict';

    const form = document.getElementById('registerOrganizationForm');
    const organizationNameInput = document.getElementById('organizationName');
    const organizationSlugInput = document.getElementById('organizationSlug');
    const nameInput = document.getElementById('name');
    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const passwordConfirmationInput = document.getElementById('passwordConfirmation');
    const termsInput = document.getElementById('terms');
    const submitButton = document.getElementById('submitButton');
    const submitButtonText = document.getElementById('submitButtonText');
    const submitSpinner = document.getElementById('submitSpinner');

    let slugEditedManually = false;
    let slugTimer = null;
    let slugRequestId = 0;
    let submitting = false;

    if (!form) return; 

    function normalizeSlug(value) {
        return String(value ?? '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, '')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '');
    }

    function showAlert(message, type = 'error') {
        const toast = window.BevatelToast;

        if (toast && typeof toast[type] === 'function') {
            toast[type](message);
        } else {
            console.error(`[${type}] ${message}`);
        }
    }

    function clearErrors() {
        document.querySelectorAll('.field-error').forEach(element => {
            element.textContent = '';
        });

        document.querySelectorAll('.invalid').forEach(element => {
            element.classList.remove('invalid');
            element.removeAttribute('aria-invalid');
        });
    }

    function setFieldError(field, message) {
        const input = document.getElementById(field);
        const error = document.getElementById(`${field}Error`);

        if (input) {
            input.classList.add('invalid');
            input.setAttribute('aria-invalid', 'true');
        }

        if (error) {
            error.textContent = message;
        }
    }

    function displayApiErrors(response) {
        const errors = response?.errors;
        if (Array.isArray(errors)) {
            for (const issue of errors) {
                const field = issue?.path?.[0];
                if (field && issue?.message) {
                    setFieldError(field, issue.message);
                }
            }

            return;
        }

        const fieldErrors = errors?.fieldErrors ?? errors;

        if (fieldErrors && typeof fieldErrors === 'object') {
            for (const [field, messages] of Object.entries(fieldErrors)) {
                const message = Array.isArray(messages) ? messages[0] : typeof messages === 'string' ? messages : null;
                if (message) {
                    setFieldError(field, message);
                }
            }
        }
    }

    function focusFirstError() {
        const firstError = document.querySelector('.field-error:not(:empty)');
        if (firstError) {
            firstError.closest('.field')?.querySelector('input')?.focus();
        }
    }

    function setSubmitting(value) {
        submitting = value;
        submitButton.disabled = value;
        submitSpinner.classList.toggle('hidden', !value);
        submitButtonText.textContent = value ? 'Creating workspace...' : 'Create organization';
    }

    function redirectToLogin() {
        window.setTimeout(() => {
            window.location.href = '/admin';
        }, 1800);
    }
 
    document.querySelectorAll('.password-toggle').forEach(button => {
        button.addEventListener('click', () => {
            const target = document.getElementById(button.dataset.target);
            if (!target) return;
            const isHidden = target.type === 'password';
            target.type = isHidden ? 'text' : 'password';
            button.textContent = isHidden ? 'Hide' : 'Show';
            button.setAttribute('aria-label',isHidden ? 'Hide password' : 'Show password');
        });
    });
 
    organizationNameInput.addEventListener('input', () => {
        if (slugEditedManually) return;
        const requestedName = organizationNameInput.value;
        const generated = normalizeSlug(requestedName);
        organizationSlugInput.value = generated;
        clearTimeout(slugTimer);
        const requestId = ++slugRequestId;
        if (!generated) return;

        slugTimer = window.setTimeout(async () => {
            try {
                const result = await window.apiRequest(
                    '/api/auth/register-organization/slug?name=' +
                        encodeURIComponent(requestedName),
                    {
                        method: 'GET',
                        auth: false,
                        showErrors: false,
                    }
                );

                if (
                    requestId === slugRequestId &&
                    !slugEditedManually &&
                    organizationNameInput.value === requestedName &&
                    result?.data?.slug
                ) {
                    organizationSlugInput.value = normalizeSlug(result.data.slug);
                }
            } catch (error) {
                console.warn('Slug generation failed:', error);
            }
        }, 450);
    });

    organizationSlugInput.addEventListener('input', () => {
        slugEditedManually = true;
        ++slugRequestId;
        clearTimeout(slugTimer);

        organizationSlugInput.value = normalizeSlug(organizationSlugInput.value);
    });
 
    [
        organizationNameInput,
        organizationSlugInput,
        nameInput,
        emailInput,
        passwordInput,
        passwordConfirmationInput,
    ].forEach(input => {
        input.addEventListener('input', () => {
            input.classList.remove('invalid');
            input.removeAttribute('aria-invalid');
            const error = document.getElementById(`${input.id}Error`);
            if (error) error.textContent = '';
        });
    });
 
    function validateForm() {
        clearErrors();
        let valid = true;
        const organizationName = organizationNameInput.value.trim();
        const organizationSlug = organizationSlugInput.value.trim();
        const name = nameInput.value.trim();
        const email = emailInput.value.trim();
        const password = passwordInput.value;
        const passwordConfirmation = passwordConfirmationInput.value;

        if (organizationName.length < 2 || organizationName.length > 150) {
            setFieldError('organizationName','Organization name must contain 2 to 150 characters.');
            valid = false;
        }

        if (organizationSlug.length < 2 || organizationSlug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(organizationSlug)) {
            setFieldError('organizationSlug','Use 2 to 100 lowercase letters, numbers, or hyphens.');
            valid = false;
        }

        if (name.length < 2 || name.length > 100) {
            setFieldError('name','Please enter your full name (2 to 100 characters).');
            valid = false;
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setFieldError('email', 'Please enter a valid email address.');
            valid = false;
        }

        if (password.length < 8 || password.length > 128) {
            setFieldError('password','Password must contain 8 to 128 characters.');
            valid = false;
        }

        if (password !== passwordConfirmation) {
            setFieldError('passwordConfirmation','Password confirmation does not match.');
            valid = false;
        }

        if (!termsInput.checked) {
            valid = false;
        }

        if (!valid) {
            const firstError = document.querySelector('.field-error:not(:empty)');

            if (firstError) {
                showAlert(firstError.textContent, 'error');
                focusFirstError();
            } else {
                showAlert('Please confirm that you agree to create this organization.','error');
                termsInput.focus();
            }
        }

        return valid;
    }
 
    form.addEventListener('submit', async event => {
        event.preventDefault();

        if (submitting) return;
        if (!validateForm()) return;

        const payload = {
            organizationName: organizationNameInput.value.trim(),
            organizationSlug: organizationSlugInput.value.trim(),
            name: nameInput.value.trim(),
            email: emailInput.value.trim().toLowerCase(),
            password: passwordInput.value,
            passwordConfirmation: passwordConfirmationInput.value,
        };

        setSubmitting(true);
        let organizationCreated = false;
        try {
            const result = await window.apiRequest(
                '/api/auth/register-organization',
                {
                    method: 'POST',
                    auth: false,
                    body: JSON.stringify(payload),
                }
            );

            organizationCreated = true;
            const organizationId = result?.data?.organization?.id;
            if (!organizationId) {
                showAlert('Organization created. Please sign in to continue.','warning');
                redirectToLogin();
                return;
            }
 
            let loginResult;
            try {
                loginResult = await window.apiRequest(
                    '/api/auth/login',
                    {
                        method: 'POST',
                        auth: false,
                        showErrors: false,
                        body: JSON.stringify({
                            organizationId,
                            email: payload.email,
                            password: payload.password,
                        }),
                    }
                );
            } catch (loginError) {
                console.error('Automatic login failed:', loginError);
                showAlert('Organization created successfully. Please sign in manually.','warning');
                redirectToLogin();
                return;
            }
 
            const accessToken = loginResult?.data?.accessToken ?? loginResult?.accessToken;
            if (!accessToken) {
                showAlert('Organization created successfully. Please sign in to continue.','warning');
                redirectToLogin();
                return;
            }
 
            localStorage.setItem('bevatel_token', accessToken);
            localStorage.setItem('bevatel_email', payload.email);

            const refreshToken = loginResult?.data?.refreshToken ?? loginResult?.refreshToken;
            if (refreshToken) {
                localStorage.setItem('refreshToken', refreshToken);
            }

            localStorage.setItem('organizationId',String(organizationId));
            const organizationSlug = result?.data?.organization?.slug;
            if (organizationSlug) {
                localStorage.setItem('organizationSlug', organizationSlug);
            }
 
            showAlert('Organization created successfully. Welcome to Bevatel!','success');
            window.setTimeout(() => {window.location.href = '/admin/dashboard.html';}, 1500);

        } catch (error) {
            console.error('Organization registration error:', error);

            if (error.data) {
                displayApiErrors(error.data);
                focusFirstError();
            }

            if (!error.toastShown) {
                showAlert(
                    organizationCreated
                        ? 'Your organization was created. Please sign in to continue.'
                        : error.message || 'Unable to create organization.',
                    organizationCreated ? 'warning' : 'error'
                );
            }
        } finally {
            setSubmitting(false);
        }
    });
})();
