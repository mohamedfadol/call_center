import { z } from "zod";
const text = (max: number) => z.string().trim().min(1).max(max);
const localeSchema = z
  .object({
    brand: text(80),
    title: text(150),
    description: text(600),
    cta: text(60),
    featuresTitle: text(100),
    pricingTitle: text(100),
    faqTitle: text(100),
    footer: text(300),
    features: z
      .array(z.object({ title: text(100), description: text(400) }).strict())
      .max(12),
    faqs: z
      .array(z.object({ question: text(200), answer: text(600) }).strict())
      .max(20),
  })
  .strict();
export const landingSchema = localeSchema
  .extend({
    login: z
      .object({
        heading: text(100).optional(),
        description: text(300).optional(),
        headingAr: text(100).optional(),
        descriptionAr: text(300).optional(),
        layout: z.enum(["split", "center"]).optional(),
        showFeatures: z.boolean().optional(),
        showFooter: z.boolean().optional(),
        showPricing: z.boolean().optional(),
        showLanguage: z.boolean().optional(),
      })
      .strict()
      .optional(),
    ar: localeSchema.optional(),
    accent: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    seoTitle: text(150).optional(),
    seoDescription: text(300).optional(),
    seoTitleAr: text(150).optional(),
    seoDescriptionAr: text(300).optional(),
  })
  .strict();
export const defaultLanding = {
  brand: "Tiara Group",
  title: "Every conversation. One powerful platform.",
  description:
    "Manage customer conversations, voice calls and teams in one workspace.",
  cta: "Explore plans",
  featuresTitle: "Everything your team needs",
  pricingTitle: "Choose your plan",
  faqTitle: "Frequently asked questions",
  footer: "Tiara Group · Customer engagement platform",
  features: [
    {
      title: "WhatsApp",
      description: "Manage customer messages in a shared inbox.",
    },
    {
      title: "Voice & SIP",
      description: "Connect your phone system and manage calls.",
    },
    {
      title: "Teams",
      description: "Organize agents and conversation assignments.",
    },
    {
      title: "Campaigns",
      description: "Manage messaging campaigns with eligible plans.",
    },
    {
      title: "Reports",
      description: "Review contact center activity.",
    },
    {
      title: "Mobile app",
      description: "Access supported agent workflows on mobile.",
    },
  ],
  faqs: [
    {
      question: "Which plans are available?",
      answer: "Published plans and their current prices appear below.",
    },
    {
      question: "Can I use an existing PBX?",
      answer:
        "Supported PBX configurations can be connected during onboarding.",
    },
  ],
};
