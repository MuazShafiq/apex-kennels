const outcome = document.querySelector('[data-alert-outcome]');
if (outcome) {
  const field = document.querySelector('[data-provider-field]');
  const messageId = field.querySelector('input');
  function updateMessageField() {
    const notSent = outcome.querySelector('input[value="true"]').checked;
    field.hidden = notSent;
    messageId.disabled = notSent;
    messageId.required = !notSent;
  }
  outcome.addEventListener('change', updateMessageField);
  updateMessageField();
}
