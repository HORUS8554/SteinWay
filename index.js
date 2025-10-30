const { Client, GatewayIntentBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, REST, Routes, ComponentType, AttachmentBuilder } = require('discord.js');
require('dotenv').config();

// --- CONFIGURATION PRINCIPALE ---
const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID; // Optionnel, pour enregistrer les commandes rapidement

const GRID_SIZE = 3; 
const TIMEOUT_MS = 5 * 60 * 1000;

// 🚨 CHEMIN DE L'IMAGE : Assurez-vous que le fichier 'ticket_cash.webp' est dans le même dossier.
const TICKET_IMAGE_PATH = './ticket.webp'; 


// --- FONCTIONS UTILITAIRES ---

function randChoice(arr){return arr[Math.floor(Math.random()*arr.length)];}
function randAmount(min,max){return Math.floor(Math.random()*(max-min+1)+min);}

function makeTicketPrizes(size){
  const total = size*size;
  const prizes = [];
  let hasWin = false;
  for(let i=0;i<total;i++){
    if(Math.random()<0.45 || (i === total - 1 && !hasWin)){
      const amount = randAmount(5000,500000);
      prizes.push(`💰 ${amount.toLocaleString()}$`);
      hasWin = true;
    }else{
      prizes.push('😭 Perdu');
    }
  }
  return prizes;
}

// --- CONFIGURATION DES COMMANDES ---

const scratchCommand=new SlashCommandBuilder().setName('scratch').setDescription('Crée un ticket à gratter FDJ stylisé avec image');

async function registerCommands(){
  const rest=new REST({version:'10'}).setToken(TOKEN);
  try{
    if(GUILD_ID){
      await rest.put(Routes.applicationGuildCommands(CLIENT_ID,GUILD_ID),{body:[scratchCommand.toJSON()]});
      console.log('Commandes enregistrées sur le serveur.');
    }else{
      await rest.put(Routes.applicationCommands(CLIENT_ID),{body:[scratchCommand.toJSON()]});
      console.log('Commandes globales enregistrées.');
    }
  }catch(e){console.error("Erreur lors de l'enregistrement des commandes:", e);}
}

// --- INITIALISATION DU CLIENT ---
// ⚠️ CETTE LIGNE DOIT ÊTRE AVANT TOUT client.on ou client.once !
const client=new Client({intents:[GatewayIntentBits.Guilds]});

client.once('ready',()=>{
  console.log(`Connecté en tant que ${client.user.tag}`);
  registerCommands();
});

// --- GESTION DES INTERACTIONS (COMMANDE /scratch) ---

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === 'scratch') {
    
    // 1. TENTATIVE DE DÉFÉRENCE (Gestion des erreurs d'expiration 10062)
    try {
        await interaction.deferReply({ ephemeral: true }); 
    } catch (error) {
        // Si l'interaction est inconnue (timeout), on log et on sort.
        if (error.code === 10062) {
            console.error("L'interaction a expiré (Erreur 10062). Impossible de répondre à l'utilisateur.");
            return; 
        }
        // Pour toute autre erreur de déférence, on log et on sort.
        console.error("Erreur inconnue lors de la déférence:", error);
        return;
    }

    // 2. EXÉCUTION DU JEU (Se produit UNIQUEMENT si la déférence a réussi)
    try {
        const prizes = makeTicketPrizes(GRID_SIZE);
        const revealed = new Set();
        
        // Chargement de l'image statique
        const staticTicketImage = new AttachmentBuilder(TICKET_IMAGE_PATH, { name: 'ticket_cash_fdj.webp' }); 

        const components = [];
        let idx = 0;
        for (let y = 0; y < GRID_SIZE; y++) {
            const row = new ActionRowBuilder();
            for (let x = 0; x < GRID_SIZE; x++) {
                row.addComponents(
                    new ButtonBuilder()
                        .setCustomId(`scratch_${idx}`)
                        .setLabel(`GRATTER #${idx+1}`) 
                        .setStyle(ButtonStyle.Primary)
                );
                idx++;
            }
            components.push(row);
        }

        // Utilisation de editReply (car la déférence a réussi juste au-dessus)
        const reply = await interaction.editReply({
            content: 'Voici ton ticket **CASH ILLIKO** 💰. **Clique sur un bouton bleu pour gratter !**',
            files: [staticTicketImage],
            components,
            ephemeral: false, 
            fetchReply: true
        });

        // --- COLLECTEUR D'INTERACTIONS ---
        
        const collector = reply.createMessageComponentCollector({ componentType: ComponentType.Button, time: TIMEOUT_MS });
        
        collector.on('collect',async i=>{
          if(i.user.id!==interaction.user.id)return i.reply({content:"Ce ticket n'est pas à toi. Démarre le tien avec `/scratch`.",ephemeral:true});

          const id=parseInt(i.customId.split('_')[1]);
          if(revealed.has(id))return i.reply({content:'Déjà gratté ! Choisis une autre case.',ephemeral:true});

          revealed.add(id); 
          
          const buttonIndex = components.findIndex(row => row.components.some(b => b.customId === i.customId));
          if (buttonIndex !== -1) {
            const button = components[buttonIndex].components.find(b => b.customId === i.customId);
            
            if (prizes[id].startsWith('💰')) {
                button.setLabel(`🎉 GAGNÉ : ${prizes[id].replace('💰 ', '')}`);
                button.setStyle(ButtonStyle.Success);
            } else {
                button.setLabel('🥲 PERDU !');
                button.setStyle(ButtonStyle.Danger);
            }
            button.setDisabled(true);
          }
          
          await i.update({components: components});
    
          await interaction.followUp({content:`Tu as gratté la case **${id+1}** et tu as obtenu : **${prizes[id]}**`,ephemeral:true});
    
          if(revealed.size===prizes.length)collector.stop('done');
        });
    
        collector.on('end',async(collected, reason)=>{
          const totalWin = prizes.reduce((sum, prize) => {
            if (prize.startsWith('💰')) {
              const amount = parseInt(prize.replace(/[^0-9]/g, ''));
              return sum + amount;
            }
            return sum;
          }, 0);
    
          components.forEach(row => row.components.forEach(b => {
            if (!b.disabled) {
              b.setLabel('TERMINÉ');
              b.setStyle(ButtonStyle.Secondary);
              b.setDisabled(true);
            }
          }));
          
          let finalMessage = `Fin du jeu ! ${revealed.size}/${prizes.length} cases grattées.`;
          
          if (totalWin > 0) {
            finalMessage += `\n**Félicitations !** 🎉 Ton gain total est de **${totalWin.toLocaleString()}$** !`;
          } else {
            finalMessage += "\n**Dommage...** 😔 Tu n'as rien gagné cette fois-ci.";
          }
          
          try{
            const finalImage = new AttachmentBuilder(TICKET_IMAGE_PATH, { name: 'ticket_cash_fdj.webp' });
            await reply.edit({content: finalMessage, files:[finalImage], components});
          }catch(e){console.error("Erreur lors de l'édition finale:", e);}
        });

    } catch (error) {
        // Gère les erreurs APRES la déférence (erreurs de fichier, etc.)
        console.error("Erreur critique survenue APRÈS la déférence:", error);
    }
  }
});


// --- CONNEXION ---
client.login(TOKEN);