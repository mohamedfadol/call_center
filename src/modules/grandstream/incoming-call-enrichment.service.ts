import prisma from '../../../shared/prisma';

export interface IncomingCallEnrichmentInput {
  organizationId: string;
  callerNumber: string;
  ringGroupExtension?: string | null;
}

function normalizePhone(value: string): string {
  const cleaned = value.replace(/[^\d+]/g, '');
  if (cleaned.startsWith('00')) {
    return `+${cleaned.slice(2)}`;
  }
  return cleaned;
}

function phoneVariants(value: string): string[] {
  const normalized = normalizePhone(value);
  const digits = normalized.replace(/\D/g, '');
  const variants = new Set<string>([value.trim(),normalized,digits]);
  if (digits.startsWith('966') && digits.length === 12) {
    variants.add(`+${digits}`);
    variants.add(`0${digits.slice(3)}`);
  }

  if (digits.startsWith('05') && digits.length === 10) {
    variants.add(`+966${digits.slice(1)}`);
    variants.add(`966${digits.slice(1)}`);
  }

  if (digits.startsWith('5') && digits.length === 9) {
    variants.add(`05${digits}`);
    variants.add(`+966${digits}`);
  }

  return [...variants].filter(Boolean);
}

export async function enrichIncomingCall(input: IncomingCallEnrichmentInput) {
  const numbers = phoneVariants(input.callerNumber);
  const [contact, identity, ringGroup] = await Promise.all([
    prisma.contact.findFirst({
      where: {
        organizationId: input.organizationId,
        phone: { in: numbers },
      },
      select: {
        id: true,
        displayName: true,
        phone: true,
      },
    }),

    prisma.contactIdentity.findFirst({
      where: {
        organizationId: input.organizationId,
        channel: 'PHONE',
        OR: [
          { phone: { in: numbers } },
          { externalId: { in: numbers } },
        ],
      },
      select: {
        contact: {
          select: {
            id: true,
            displayName: true,
            phone: true,
          },
        },
      },
    }),

    input.ringGroupExtension
      ? prisma.pbxRingGroup.findFirst({
          where: {
            organizationId: input.organizationId,
            extension: input.ringGroupExtension,
          },
          select: {
            id: true,
            name: true,
            extension: true,
          },
        })
      : Promise.resolve(null),
  ]);

  const resolvedContact = contact ?? identity?.contact ?? null;

  return {
    caller: {
      number: input.callerNumber,
      name: resolvedContact?.displayName ?? null,
      contactId: resolvedContact?.id ?? null,
    },
    ringGroup,
  };
}