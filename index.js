const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
  ChannelType,
  PermissionFlagsBits,
  Events,
  REST,
  Routes
} = require('discord.js');

const fs = require('fs');
const path = require('path');

// ==================== CONFIG ====================
const config = {
  token:          process.env.TOKEN,
  clientId:       process.env.CLIENT_ID,
  guildId:        process.env.GUILD_ID,

  staffRoleId:     process.env.STAFF_ROLE_ID,
  ticketCategoryId: process.env.TICKET_CATEGORY_ID,
  logChannelId:    process.env.LOG_CHANNEL_ID,
  panelChannelId:  process.env.PANEL_CHANNEL_ID,
};

// ==================== TICKET COUNTER ====================
const counterFile = path.join(__dirname, 'tickets.json');
let ticketCounter = 1;
if (fs.existsSync(counterFile)) {
  try {
    const data = JSON.parse(fs.readFileSync(counterFile, 'utf8'));
    ticketCounter = (data.lastTicketNumber || 0) + 1;
  } catch (e) {
    console.error('Error reading counter file:', e);
  }
}

function saveCounter() {
  fs.writeFileSync(counterFile, JSON.stringify({ lastTicketNumber: ticketCounter - 1 }, null, 2));
}

// Transcripts folder
const transcriptsDir = path.join(__dirname, 'transcripts');
if (!fs.existsSync(transcriptsDir)) fs.mkdirSync(transcriptsDir);

// ==================== REGISTER /setup COMMAND ====================
const commands = [
  { name: 'setup', description: 'Send the AGF ticket panel to the fixed channel (admin only)' },
];

const rest = new REST({ version: '10' }).setToken(config.token);

(async () => {
  try {
    console.log('Registering slash commands...');
    await rest.put(
      Routes.applicationGuildCommands(config.clientId, config.guildId),
      { body: commands }
    );
    console.log('Commands registered!');
  } catch (error) {
    console.error('Command registration failed:', error);
  }
})();

// ==================== CLIENT ====================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ]
});

client.once(Events.ClientReady, () => {
  console.log(`[READY] Logged in as ${client.user.tag}`);
});

// ==================== /setup - Always sends to fixed panel channel ====================
client.on(Events.InteractionCreate, async interaction => {
  if (interaction.isChatInputCommand() && interaction.commandName === 'setup') {
    if (!interaction.member.permissions.has('Administrator')) {
      return interaction.reply({ content: 'Only admins can use /setup.', ephemeral: true });
    }

    const panelChannel = interaction.guild.channels.cache.get(config.panelChannelId);
    if (!panelChannel || panelChannel.type !== ChannelType.GuildText) {
      return interaction.reply({ content: 'Error: Fixed panel channel not found or invalid.', ephemeral: true });
    }

    const embed = new EmbedBuilder()
      .setColor('#2f3136')
      .setTitle('AGF Support')
      .setDescription('Applying or need help? Open a ticket by clicking one of the buttons below →')
      .setFooter({ text: 'Today at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('create_ticket_join_agf')
        .setLabel('Join AGF')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⭐'),
      new ButtonBuilder()
        .setCustomId('create_ticket_general')
        .setLabel('General Support')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('📩'),
      new ButtonBuilder()
        .setCustomId('create_ticket_report')
        .setLabel('Report AGF Member')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⚠️')
    );

    await panelChannel.send({ embeds: [embed], components: [row] });

    await interaction.reply({ content: 'Ticket panel sent to the support channel!', ephemeral: true });
  }

  // ==================== BUTTON HANDLER ====================
  if (interaction.isButton()) {
    const guild = interaction.guild;
    const member = interaction.member;
    const channel = interaction.channel;

    const ticketButtons = {
      'create_ticket_join_agf': { name: 'Join AGF', emoji: '⭐' },
      'create_ticket_general': { name: 'General Support', emoji: '📩' },
      'create_ticket_report': { name: 'Report AGF Member', emoji: '⚠️' }
    };

    const customId = interaction.customId;

    if (ticketButtons[customId]) {
      const existing = guild.channels.cache.find(ch =>
        ch.name.startsWith('ticket-') && ch.topic?.includes(member.id)
      );

      if (existing) {
        return interaction.reply({ content: `You already have an open ticket: ${existing}`, ephemeral: true });
      }

      await interaction.deferReply({ ephemeral: true });

      const ticketNumber = ticketCounter.toString().padStart(3, '0');
      ticketCounter++;
      saveCounter();

      const category = ticketButtons[customId].name;

      const overwrites = [
        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
        { id: config.staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] },
      ];

      let parent = guild.channels.cache.get(config.ticketCategoryId);
      if (parent?.type !== ChannelType.GuildCategory) parent = null;

      const channel = await guild.channels.create({
        name: `ticket-${ticketNumber}-${member.user.username}`.toLowerCase(),
        type: ChannelType.GuildText,
        parent,
        topic: `Ticket #${ticketNumber} | Owner: ${member.id} | Type: ${category}`,
        permissionOverwrites: overwrites,
      });

      const openingEmbed = new EmbedBuilder()
        .setColor('#2f3136')
        .setTitle('AGF Support')
        .setDescription('Applying or need help? Please explain your issue in detail below.\nStaff will be with you shortly.')
        .setFooter({ text: 'Anti Gang Force • EST. May 2025' });

      const closeButtonRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('close_ticket')
          .setLabel('Close Ticket')
          .setStyle(ButtonStyle.Danger)
          .setEmoji('🔒')
      );

      await channel.send({
        content: `${member} | <@&${config.staffRoleId}>`,
        embeds: [openingEmbed],
        components: [closeButtonRow]
      });

      await interaction.editReply({ content: `Your ticket has been created: ${channel}`, ephemeral: true });
    }

    if (customId === 'close_ticket') {
      if (!member.roles.cache.has(config.staffRoleId)) {
        return interaction.reply({ content: 'Only staff can close tickets.', ephemeral: true });
      }

      const closingEmbed = new EmbedBuilder()
        .setColor('#2f3136')
        .setTitle('AGF Ticket Manager')
        .setDescription('This ticket is being closed...\nTranscript will be generated and sent.')
        .setFooter({ text: 'Closing in 5 seconds' });

      await interaction.reply({ embeds: [closingEmbed] });

      await new Promise(r => setTimeout(r, 5000));

      const transcriptData = await generateTranscriptWithStats(channel);
      const transcriptPath = transcriptData.path;

      const ticketNumber = channel.name.match(/ticket-(\d+)/)?.[1] || 'unknown';
      const ownerId = channel.topic?.match(/Owner: (\d+)/)?.[1];
      const owner = ownerId ? `<@${ownerId}>` : 'Unknown';
      const category = channel.topic?.match(/Type: (.+)/)?.[1] || 'Unknown';

      if (config.logChannelId) {
        const logCh = guild.channels.cache.get(config.logChannelId);
        if (logCh) {
          const logEmbed = new EmbedBuilder()
            .setColor('#2f3136')
            .setTitle('AGF - Ticket manager')
            .setDescription(
              `<Server-Info>\n\n` +
              `Server: ${guild.name} (${guild.id})\n` +
              `Channel: ${channel.name} (${channel.id})\n` +
              `Messages: ${transcriptData.totalMessages}\n` +
              `Attachments Saved: ${transcriptData.attachmentsSaved}\n` +
              `Attachments Skipped: ${transcriptData.attachmentsSkipped} (due maximum file size limits.)`
            )
            .addFields(
              {
                name: 'Ticket Info',
                value: `**Ticket Owner:** ${owner}\n**Ticket Name:** ${channel.name}\n**Panel Name:** ${category}`,
                inline: false
              },
              {
                name: 'Users in transcript',
                value: Object.entries(transcriptData.userMessageCounts)
                  .map(([id, count]) => `<@${id}> - ${count} messages`)
                  .join('\n') || 'No messages',
                inline: false
              }
            )
            .setTimestamp();

          const logMessage = await logCh.send({
            embeds: [logEmbed],
            files: transcriptPath ? [{ attachment: transcriptPath, name: `transcript-${channel.name}.html` }] : []
          });

          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel('Direct Link')
              .setStyle(ButtonStyle.Link)
              .setURL(logMessage.url)
          );

          await logCh.send({ components: [row] });

          await interaction.followUp({ content: `Transcript sent to log channel: ${logMessage.url}`, ephemeral: true });
        }
      }

      if (ownerId) {
        try {
          const ownerUser = await client.users.fetch(ownerId);
          await ownerUser.send({
            embeds: [
              new EmbedBuilder()
                .setColor('#2f3136')
                .setTitle(`Your AGF Ticket #${ticketNumber} closed`)
                .setDescription('Your ticket has been closed by staff. Transcript attached.')
                .setFooter({ text: 'Anti Gang Force • EST. May 2025' })
            ],
            files: transcriptPath ? [{ attachment: transcriptPath, name: `transcript-${channel.name}.html` }] : []
          });
        } catch (e) {
          console.log('Could not DM owner:', e);
        }
      }

      await channel.delete();
    }
  }
});

// ==================== FULL TRANSCRIPT GENERATION ====================
async function generateTranscriptWithStats(channel) {
  try {
    let allMessages = [];
    let lastId = null;
    let attempts = 0;
    const maxAttempts = 20;

    while (attempts < maxAttempts) {
      const options = { limit: 100 };
      if (lastId) options.before = lastId;

      const batch = await channel.messages.fetch(options).catch(err => {
        console.error('Fetch batch failed:', err);
        return new discord.Collection();
      });

      if (batch.size === 0) break;

      allMessages = allMessages.concat([...batch.values()]);
      lastId = batch.last()?.id;

      attempts++;
      if (batch.size < 100) break;
    }

    const sorted = allMessages.reverse();

    const safeName = channel.name.replace(/[^a-z0-9-]/gi, '');
    const filename = path.join(transcriptsDir, `transcript-${safeName}-${Date.now()}.html`);

    let totalMessages = sorted.length;
    let attachmentsSaved = 0;
    let attachmentsSkipped = 0;
    const userMessageCounts = {};

    let html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Transcript • ${channel.name}</title>
  <style>
    body { font-family: Arial, sans-serif; background:#0f172a; color:#e0e0ff; padding:20px; line-height:1.6; }
    h1 { color:#3b82f6; }
    .msg { margin:12px 0; padding:8px; border-left:4px solid #3b82f6; background:#1a1e2e; border-radius:4px; }
    .time { color:#94a3b8; font-size:0.85em; }
    .author { color:#60a5fa; font-weight:bold; }
    a { color:#3b82f6; }
  </style>
</head>
<body>
  <h1>Ticket Transcript • ${channel.name}</h1>
  <p><strong>Server:</strong> ${channel.guild.name} (${channel.guild.id})</p>
  <p><strong>Channel created:</strong> ${channel.createdAt.toLocaleString()}</p>
  <hr>`;

    for (const msg of sorted) {
      const userId = msg.author.id;
      userMessageCounts[userId] = (userMessageCounts[userId] || 0) + 1;

      const time = msg.createdAt.toLocaleString();
      const author = msg.member?.displayName || msg.author.tag || msg.author.username;
      let content = msg.cleanContent ? msg.cleanContent.replace(/\n/g, '<br>') : '[System / No text]';

      if (msg.attachments.size > 0) {
        for (const att of msg.attachments.values()) {
          if (att.size < 8 * 1024 * 1024) {
            content += `<br><a href="${att.url}" target="_blank">[Attachment: ${att.name} (${(att.size / 1024).toFixed(1)} KB)]</a>`;
            attachmentsSaved++;
          } else {
            content += `<br>[Skipped large attachment: ${att.name} (${(att.size / (1024*1024)).toFixed(1)} MB)]`;
            attachmentsSkipped++;
          }
        }
      }

      html += `<div class="msg">
        <span class="time">[${time}]</span>
        <span class="author">${author}:</span><br>
        ${content}
      </div>`;
    }

    html += '<hr><p>End of transcript • Generated by AGF Ticket Bot</p></body></html>';

    fs.writeFileSync(filename, html);
    console.log(`Transcript saved → ${filename} (${totalMessages} messages)`);

    return {
      path: filename,
      totalMessages,
      attachmentsSaved,
      attachmentsSkipped,
      userMessageCounts
    };
  } catch (err) {
    console.error('Transcript generation failed:', err);
    return {
      path: null,
      totalMessages: 0,
      attachmentsSaved: 0,
      attachmentsSkipped: 0,
      userMessageCounts: {}
    };
  }
}

// ==================== LOGIN ====================
client.login(config.token);