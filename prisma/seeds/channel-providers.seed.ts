import type { PrismaClient } from "../../generated/prisma/client";
 
const catalog = [
  {key:'WHATSAPP_CLOUD',name:'WhatsApp Cloud API',category:'BUSINESS_MESSAGING',description:'Connect your WhatsApp Business number and reply to customers from one inbox.',logo:'☎',color:'#0aa76f',tint:'#e7fbf2',popular:true,supported:true,channel:'WHATSAPP',fields:['name','phoneNumberId','accessToken']},
  {key:'FACEBOOK_MESSENGER',name:'Facebook Messenger',category:'BUSINESS_MESSAGING',description:'Bring conversations from your Facebook Page directly into Bevatel.',logo:'ϟ',color:'#2f74ec',tint:'#eaf2ff',popular:true,supported:true,channel:'FACEBOOK',fields:['name','pageId','accessToken']},
  {key:'INSTAGRAM',name:'Instagram Direct',category:'BUSINESS_MESSAGING',description:'Manage Instagram customer messages with your support team.',logo:'◎',color:'#d94d91',tint:'#fcebf6',supported:true,channel:'INSTAGRAM',fields:['name','instagramAccountId','accessToken']},
  {key:'TELEGRAM',name:'Telegram',category:'BUSINESS_MESSAGING',description:'Provide fast customer support through Telegram bots.',logo:'➤',color:'#289bd4',tint:'#e9f7ff',supported:false},
  {key:'TIKTOK',name:'TikTok',category:'BUSINESS_MESSAGING',description:'Reach audiences through TikTok business messaging.',logo:'♪',color:'#242638',tint:'#f0f0f3',supported:false,isNew:true},
  {key:'VIBER',name:'Viber',category:'BUSINESS_MESSAGING',description:'Keep Viber customer conversations organized.',logo:'◉',color:'#7c58ba',tint:'#f2ecfa',supported:false},
  {key:'LINE',name:'LINE',category:'BUSINESS_MESSAGING',description:'Connect a LINE Official Account for customer service.',logo:'L',color:'#04ae4e',tint:'#eafbef',supported:false},
  {key:'WECHAT',name:'WeChat',category:'BUSINESS_MESSAGING',description:'Support customers through WeChat Official Accounts.',logo:'●',color:'#08b857',tint:'#e7f9ef',supported:false},
  {key:'SIP_ASTERISK',name:'SIP / Asterisk',category:'CALLS',description:'Connect your existing PBX and manage incoming customer calls.',logo:'☎',color:'#6355d9',tint:'#eeecff',supported:true,channel:'PHONE',fields:['name','provider','sipDomain','websocketUrl']},
  {key:'TELNYX',name:'Telnyx',category:'CALLS',description:'Connect voice calls using Telnyx.',logo:'◕',color:'#4251c5',tint:'#eef0ff',supported:false},
  {key:'TWILIO_SMS',name:'Twilio SMS',category:'SMS',description:'Send and receive SMS messages from a shared inbox.',logo:'✺',color:'#e44359',tint:'#ffedf0',supported:false},
  {key:'BIRD_SMS',name:'Bird SMS',category:'SMS',description:'Connect SMS messaging through Bird.',logo:'≋',color:'#3774cf',tint:'#eaf3ff',supported:false},
  {key:'VONAGE_SMS',name:'Vonage SMS',category:'SMS',description:'Reach customers by text with Vonage.',logo:'V',color:'#292d39',tint:'#eff1f4',supported:false},
  {key:'GOOGLE_WORKSPACE',name:'Google Workspace',category:'EMAIL',description:'Bring your Google Workspace business email into Bevatel.',logo:'G',color:'#4285f4',tint:'#edf5ff',supported:false},
  {key:'GMAIL',name:'Gmail',category:'EMAIL',description:'Manage customer emails from Gmail in one place.',logo:'M',color:'#e5504d',tint:'#fff0ee',supported:false},
  {key:'MICROSOFT_365',name:'Microsoft 365',category:'EMAIL',description:'Connect your Microsoft 365 or Outlook mailbox.',logo:'▦',color:'#2379cb',tint:'#eaf4ff',supported:false,isNew:true},
  {key:'OTHER_EMAIL',name:'Other Email',category:'EMAIL',description:'Connect other email providers with IMAP and SMTP.',logo:'✉',color:'#4d9dd0',tint:'#e9f6ff',supported:false},
  {key:'WEBSITE_CHAT',name:'Website Chat',category:'LIVE_CHAT',description:'Add live chat to your website and respond from Bevatel.',logo:'▤',color:'#244b84',tint:'#eaf2fc',supported:false},
  {key:'CUSTOM_CHANNEL',name:'Custom Channel',category:'LIVE_CHAT',description:'Bring another communication provider into your inbox.',logo:'⌘',color:'#ed9b34',tint:'#fff3e7',supported:false},
] as const;

export async function seedChannelProviders(prisma: PrismaClient): Promise<void> {
  for (const [index, item] of catalog.entries()) {
    const configSchema = {
      logo: item.logo,
      tint: item.tint,
      channel: 'channel' in item ? item.channel : null,
      fields: 'fields' in item ? [...item.fields] : [],
    };
    await prisma.channelProvider.upsert({
      where: { key: item.key },
      update: {
        name: item.name,
        description: item.description,
        category: item.category,
        color: item.color,
        isSupported: item.supported,
        isPopular: 'popular' in item ? item.popular : false,
        isNew: 'isNew' in item ? item.isNew : false,
        sortOrder: index + 1,
        configSchema,
      },
      create: {
        key: item.key,
        name: item.name,
        description: item.description,
        category: item.category,
        color: item.color,
        isEnabled: true,
        isSupported: item.supported,
        isPopular: 'popular' in item ? item.popular : false,
        isNew: 'isNew' in item ? item.isNew : false,
        sortOrder: index + 1,
        configSchema,
      },
    });
    console.log(`[Catalog] ${index + 1}/${catalog.length}: ${item.key}`);
  }
}
