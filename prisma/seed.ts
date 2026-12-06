import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../shared/prisma';

async function main() {
  const organization = await prisma.organization.upsert({
    where: {
      slug: 'fadl',
    },
    update: {},
    create: {
      name: 'fadl',
      slug: 'fadl',
    },
  });

  const passwordHash = await bcrypt.hash('123456789123', 12);
  const admin = await prisma.user.upsert({
    where: {
      organizationId_email: {
        organizationId: organization.id,
        email: 'fadl@tiaragroup.com',
      },
    },
    update: {},
    create: {
      organizationId: organization.id,
      name: 'Super Admin',
      email: 'fadl@tiaragroup.com',
      passwordHash,
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
    },
  });

  console.log({
    organizationId: organization.id,
    userId: admin.id,
    email: admin.email,
    password: '123456789123',
  });

  await prisma.channelProvider.upsert({
    where: {
      key: "SIP_ASTERISK",
    },

    update: {
      name: "SIP / Asterisk",
      description: "Connect Grandstream UCM and other SIP PBX systems.",
      category: "CALLS",
      isEnabled: true,
      isSupported: true,
      isPopular: false,
      sortOrder: 10,
      configSchema: {
        fields: [
          {
            name: "name",
            label: "Connection Name",
            type: "text",
            required: true,
          },
          {
            name: "provider",
            label: "PBX Provider",
            type: "select",
            required: true,
            options: [
              {
                label: "Grandstream",
                value: "GRANDSTREAM",
              },
              {
                label: "Asterisk",
                value: "ASTERISK",
              },
            ],
          },
          {
            name: "sipDomain",
            label: "SIP Domain",
            type: "text",
            required: true,
          },
          {
            name: "websocketUrl",
            label: "WebSocket URL",
            type: "text",
            required: true,
          },
        ],
      },
    },

    create: {
      key: "SIP_ASTERISK",
      name: "SIP / Asterisk",
      description: "Connect Grandstream UCM and other SIP PBX systems.",
      category: "CALLS",
      isEnabled: true,
      isSupported: true,
      isPopular: false,
      sortOrder: 10,
      configSchema: {
        fields: [
          {
            name: "name",
            label: "Connection Name",
            type: "text",
            required: true,
          },
          {
            name: "provider",
            label: "PBX Provider",
            type: "select",
            required: true,
            options: [
              {
                label: "Grandstream",
                value: "GRANDSTREAM",
              },
              {
                label: "Asterisk",
                value: "ASTERISK",
              },
            ],
          },
          {
            name: "sipDomain",
            label: "SIP Domain",
            type: "text",
            required: true,
          },
          {
            name: "websocketUrl",
            label: "WebSocket URL",
            type: "text",
            required: true,
          },
        ],
      },
    },
  });

}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });