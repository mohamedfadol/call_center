/** Validate WhatsApp identifiers without making additional Graph API requests. */
export function validateWhatsAppAccountIds(account: {
  channel: string;
  externalAccountId?: string;
  phoneNumberId?: string;
}): string | null {
  if (account.channel !== "WHATSAPP") return null;
  if (!account.externalAccountId || !/^\d+$/.test(account.externalAccountId)) {
    return "A numeric WhatsApp Business Account ID (externalAccountId) is required. Find it in Meta Developers > WhatsApp > API Setup.";
  }
  if (!account.phoneNumberId || !/^\d+$/.test(account.phoneNumberId)) {
    return "A numeric WhatsApp Phone Number ID (phoneNumberId) is required.";
  }
  if (account.externalAccountId === account.phoneNumberId) {
    return "WhatsApp Business Account ID and Phone Number ID must be different.";
  }
  return null;
}
