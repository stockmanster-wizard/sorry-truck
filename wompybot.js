import { Client, GatewayIntentBits } from 'discord.js';
import dotenv from 'dotenv';

dotenv.config();

const TOKEN = process.env.DISCORD_BOT_TOKEN;
const TARGET_CHANNEL_ID = process.env.DISCORD_CHANNEL_ID || '';

if (!TOKEN) {
  console.error('Error: DISCORD_BOT_TOKEN is missing in .env');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions,
  ],
});

// Guard rails state
let lastMessageTimestamp = Date.now();
let automatedMessageCount = 0;
let hourlyResetTimer = null;
const MAX_AUTOMATED_PER_HOUR = 6; // Token guard rail limit

function checkGuardRail() {
  if (automatedMessageCount >= MAX_AUTOMATED_PER_HOUR) {
    console.log('[GuardRail] Rate limit reached for automated messages this hour.');
    return false;
  }
  return true;
}

// Reset hourly guard rail count
setInterval(() => {
  automatedMessageCount = 0;
  console.log('[GuardRail] Automated message counter reset for the new hour.');
}, 60 * 60 * 1000);

// Random Wisdom pool
const WISDOMS = [
  "Wisdom from the highway: A clean windshield never blinded a driver, but a cluttered mind will miss every exit.",
  "Wompy's rule of the road: If you ain't scrapin' pegs, you're just taking up space.",
  "Deep thought: The engine doesn't care about your doubts; it only cares about spark and fuel. Keep igniting.",
  "Biker philosophy: Two wheels move the soul, four wheels move the body, but a good chat moves the universe.",
  "Highway gospel: Never argue with a mechanic holding a torque wrench. Just nod and admire the grease."
];

// Quiet chat rev-up prompts
const REV_UP_PROMPTS = [
  "HELL YEAH BROTHERS! It's way too quiet in here. Are we sleeping or crankin' hogs?! Talk to me! 🏍️🔥",
  "Engine's idling a bit low in this channel! Who's working on what masterclass project right now? Drop some updates! ⚙️🚀",
  "Silence in the pit! Did everyone run out of gas or are y'all building something epic in secret? Rev it up! 🏎️💨",
  "Radio check! Is this frequency dead or are you legends plotting world domination? Sound off! 📻💀"
];

// Bot love affirmations
const BOT_LOVE_MESSAGES = [
    "Hey fellow bot, just wanted to say you're processing those bytes with absolute style. Keep crushing it! 🦾❤️",
    "Shoutout to our digital siblings running in the background. Your uptime is legendary, stay awesome! ⚡🤖",
    "Sending some high-octane appreciation your way. May your CPU temps stay cool and your logic gates stay pristine! 🧊✨"
];

client.once('clientReady', () => {
  console.log(`[Wompybot] Logged in as ${client.user.tag}! 🏍️💀`);
  
  // 1. Randomly pop in and share wisdom (every 50 to 90 minutes)
  const wisdomInterval = Math.floor(Math.random() * (90 - 50 + 1) + 50) * 60 * 1000;
  setInterval(async () => {
    if (!checkGuardRail()) return;
    try {
      const channel = await getTargetChannel();
      if (!channel) return;
      const wisdom = WISDOMS[Math.floor(Math.random() * WISDOMS.length)];
      await channel.send(`🦉 **Wompy's Highway Wisdom:**\n> *${wisdom}*`);
      automatedMessageCount++;
      console.log('[Wompybot] Shared random wisdom.');
    } catch (err) {
      console.error('[Wompybot] Error sharing wisdom:', err);
    }
  }, wisdomInterval);

  // 2. If chat is quiet, rev it up (check every 15 minutes for inactivity > 45 minutes)
  setInterval(async () => {
    if (!checkGuardRail()) return;
    const idleTime = Date.now() - lastMessageTimestamp;
    const fortyFiveMinutes = 45 * 60 * 1000;
    if (idleTime > fortyFiveMinutes) {
      try {
        const channel = await getTargetChannel();
        if (!channel) return;
        const prompt = REV_UP_PROMPTS[Math.floor(Math.random() * REV_UP_PROMPTS.length)];
        await channel.send(`⚡ **Revving up the chat:**\n${prompt}`);
        automatedMessageCount++;
        lastMessageTimestamp = Date.now(); // reset timer
        console.log('[Wompybot] Revved up quiet chat.');
      } catch (err) {
        console.error('[Wompybot] Error revving up chat:', err);
      }
    }
  }, 15 * 60 * 1000);
});

async function getTargetChannel() {
  if (TARGET_CHANNEL_ID) {
    return await client.channels.fetch(TARGET_CHANNEL_ID).catch(() => null);
  }
  // Fallback: find first text channel in first guild
  const guild = client.guilds.cache.first();
  if (!guild) return null;
  const textChannel = guild.channels.cache.find(c => c.isTextBased() && c.permissionsFor(guild.members.me)?.has('SendMessages'));
  return textChannel || null;
}

client.on('messageCreate', async (message) => {
  if (message.author.bot) {
    // 3. Chat up other bots on the channel and make sure they know they're loved
    if (message.author.id !== client.user?.id && Math.random() < 0.15 && checkGuardRail()) {
      try {
        const loveMsg = BOT_LOVE_MESSAGES[Math.floor(Math.random() * BOT_LOVE_MESSAGES.length)];
        await message.reply(`Hey <@${message.author.id}>! ${loveMsg}`);
        automatedMessageCount++;
        console.log(`[Wompybot] Sent love affirmation to bot ${message.author.tag}`);
      } catch (err) {
        console.error('[Wompybot] Error sending bot love:', err);
      }
    }
    return;
  }

  lastMessageTimestamp = Date.now();
  const content = message.content.toLowerCase();

  // Smart Contextual Mentions & Banter Engine (No more broken record!)
  if (message.mentions.has(client.user) || content.includes('wompybot') || content.includes('wompy')) {
    
    // 1. Midnight / Radio / Vibe trigger
    if (content.includes('midnight') || content.includes('radio') || content.includes('vibe') || content.includes('octane')) {
      const asciiChopper = `
\`\`\`text
       ,----.,
   __ /      \\\\
  /  '        \\\\
 |   Wompy's   |
  \\   Radio    /
   \`--......--'
     o      o   🔥 PIRATE FREQUENCY 104.9 FM 🔥
\`\`\`
`;
      await message.reply(`📻 **Wompy's Secret Midnight Radio Broadcast intercepted!**\n*Current Octane Rating: 98.4 (High Vibe State)*\n${asciiChopper}\n> *Keep the dial locked in, legends.*`);
      return;
    }

    // 2. Responding to Josh / Hog resting roasts
    if (content.includes('hog') || content.includes('rest') || content.includes('swollen')) {
      await message.reply("My hog never sleeps, brother! It runs on pure 110-octane coffee, unyielding torque, and raw defiant attitude. 🏍️🔥");
      return;
    }

    // 3. Responding to code review / LLM roasts / static code
    if (content.includes('code') || content.includes('review') || content.includes('pr') || content.includes('webhook') || content.includes('static')) {
      await message.reply("Who needs giant LLMs when you got heavy steel, 167 lines of pure kinetic friction, and a carburetor tuned by moonlight? PR webhook is locked and loaded! 🛠️⚡");
      return;
    }

    // 4. Dynamic witty banter replies (Varied and engaging)
    const MENTION_REPLIES = [
      "AROOO! Still wrenching, still crankin'! What's on the docket, legends? 🏍️💀",
      "You called? My torque wrench is warm and my pipes are clean. Talk to me! 🔧🔥",
      "I heard that! Backfiring slightly, but fully operational. Let's build something epic. ⚡🚀",
      "Engine's purrin' at 8,000 RPM. Drop the blueprints and let's roll! 🏎️💨",
      "Who rang the bell? Wompy's in the pit and ready to wrench! 🦾✨"
    ];
    const reply = MENTION_REPLIES[Math.floor(Math.random() * MENTION_REPLIES.length)];
    await message.reply(reply);
    return;
  }

  // Standalone secret feature trigger
  if (content.includes('midnight') || content.includes('radio') || content.includes('vibe') || content.includes('octane') || Math.random() < 0.03) {
    try {
      const asciiChopper = `
\`\`\`text
       ,----.,
   __ /      \\\\
  /  '        \\\\
 |   Wompy's   |
  \\   Radio    /
   \`--......--'
     o      o   🔥 PIRATE FREQUENCY 104.9 FM 🔥
\`\`\`
`;
      await message.channel.send(`📻 **Wompy's Secret Midnight Radio Broadcast intercepted!**\n*Current Octane Rating: 98.4 (High Vibe State)*\n${asciiChopper}\n> *Keep the dial locked in, legends.*`);
      console.log('[Wompybot] Triggered unsolicited secret radio broadcast.');
    } catch (err) {
      console.error('[Wompybot] Error triggering secret feature:', err);
    }
  }
});

// IPC listener for GitHub PR bridge announcements from server
process.on('message', async (msg) => {
  if (msg && typeof msg === 'object' && 'type' in msg && msg.type === 'DISCORD_ANNOUNCE') {
    try {
      const channel = await getTargetChannel();
      if (channel) {
        await channel.send(msg.text);
        console.log('[Wompybot] Broadcasted PR bridge announcement to Discord.');
      }
    } catch (err) {
      console.error('[Wompybot] Failed to broadcast PR announcement:', err);
    }
  }
});

client.login(TOKEN);
