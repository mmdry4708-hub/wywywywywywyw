const {
    Client,
    GatewayIntentBits,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const {
    joinVoiceChannel,
    createAudioPlayer,
    createAudioResource,
    AudioPlayerStatus
} = require("@discordjs/voice");

const play = require("play-dl");

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

const queue = new Map();

client.on("ready", () => {
    console.log(`${client.user.tag} is online!`);
});

// 🎛️ BUTTONS
function getButtons() {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("pause").setLabel("⏸️ Pause").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("resume").setLabel("▶️ Resume").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("skip").setLabel("⏭ Skip").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId("loop").setLabel("🔁 Loop").setStyle(ButtonStyle.Secondary)
    );
}

client.on("messageCreate", async (message) => {
    if (!message.guild || message.author.bot) return;

    const serverQueue = queue.get(message.guild.id);
    const content = message.content.toLowerCase();

    // ▶️ PLAY
    if (content.startsWith("-p")) {

        if (!message.member.voice.channel) {
            return message.reply("Join a voice channel first!");
        }

        const args = message.content.split(/ +/).slice(1);
        if (!args.length) return message.reply("Provide a song name or URL!");

        const query = args.join(" ");
        let song;

        try {
            if (!play.yt_validate(query)) {
                const results = await play.search(query, { limit: 1 });
                if (!results.length) return message.reply("No results found!");
                song = { title: results[0].title, url: results[0].url };
            } else {
                const info = await play.video_info(query);
                song = { title: info.video_details.title, url: query };
            }
        } catch {
            return message.reply("Error finding song");
        }

        if (!serverQueue) {
            const queueConstruct = {
                voiceChannel: message.member.voice.channel,
                connection: null,
                player: createAudioPlayer(),
                songs: [],
                loop: false
            };

            queueConstruct.songs.push(song);
            queue.set(message.guild.id, queueConstruct);

            try {
                const connection = joinVoiceChannel({
                    channelId: message.member.voice.channel.id,
                    guildId: message.guild.id,
                    adapterCreator: message.guild.voiceAdapterCreator
                });

                queueConstruct.connection = connection;
                playSong(message.guild, queueConstruct.songs[0], message);

            } catch {
                queue.delete(message.guild.id);
                return message.reply("Error joining VC");
            }

        } else {
            serverQueue.songs.push(song);
            message.channel.send(`Added **${song.title}** to queue`);
        }
    }

    // ⏭ SKIP
    else if (content === "-s") {
        if (!serverQueue) return message.reply("No songs playing");
        serverQueue.player.stop();
    }

    // 🔁 LOOP
    else if (content === "-r") {
        if (!serverQueue) return message.reply("No songs playing");
        serverQueue.loop = !serverQueue.loop;
        message.channel.send(`Loop: ${serverQueue.loop ? "ON" : "OFF"}`);
    }

    // 📜 QUEUE
    else if (content === "-q") {
        if (!serverQueue || !serverQueue.songs.length) return message.reply("Queue empty");

        const list = serverQueue.songs
            .map((s, i) => `${i + 1}. ${s.title}`)
            .join("\n");

        message.channel.send(`🎶 Queue:\n${list}`);
    }
});

// 🎛️ BUTTON INTERACTION
client.on("interactionCreate", async (interaction) => {
    if (!interaction.isButton()) return;

    const serverQueue = queue.get(interaction.guild.id);
    if (!serverQueue) return;

    if (interaction.customId === "pause") {
        serverQueue.player.pause();
        interaction.reply("Paused ⏸️");
    }

    if (interaction.customId === "resume") {
        serverQueue.player.unpause();
        interaction.reply("Resumed ▶️");
    }

    if (interaction.customId === "skip") {
        serverQueue.player.stop();
        interaction.reply("Skipped ⏭");
    }

    if (interaction.customId === "loop") {
        serverQueue.loop = !serverQueue.loop;
        interaction.reply(`Loop: ${serverQueue.loop ? "ON" : "OFF"}`);
    }
});

async function playSong(guild, song, message) {
    const serverQueue = queue.get(guild.id);

    if (!song) {
        serverQueue.connection.destroy();
        queue.delete(guild.id);
        return;
    }

    try {
        const stream = await play.stream(song.url);
        const resource = createAudioResource(stream.stream, {
            inputType: stream.type
        });

        serverQueue.player.play(resource);
        serverQueue.connection.subscribe(serverQueue.player);

        message.channel.send({
            content: `🎵 Now playing: **${song.title}**`,
            components: [getButtons()]
        });

    } catch {
        serverQueue.songs.shift();
        playSong(guild, serverQueue.songs[0], message);
    }

    serverQueue.player.once(AudioPlayerStatus.Idle, () => {
        if (serverQueue.loop) {
            playSong(guild, serverQueue.songs[0], message);
        } else {
            serverQueue.songs.shift();
            playSong(guild, serverQueue.songs[0], message);
        }
    });
}

client.login(process.env.TOKEN);