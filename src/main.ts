// src/main.ts

interface GameState {
    gameType: string;
    board: any[];
    marks: { [key: string]: string };
    nextTurn: string;
    isBotMatch: boolean;
    botUserId: string;
    maxPlayers: number;
}

// =======================================================================
// PART 1: REMOTE PROCEDURE CALLS (RPCs)
// =======================================================================

const helloWorld: nkruntime.RpcFunction = function (ctx, logger, nk, payload): string {
    logger.debug(`[helloWorld] RPC called by userId: ${ctx.userId}`);
    logger.debug(`[helloWorld] Payload received: ${payload}`);
    
    const response = JSON.stringify({ message: "Game Server says Hello!", userId: ctx.userId });
    logger.debug(`[helloWorld] Sending response: ${response}`);
    
    return response;
}

const try_join_or_create: nkruntime.RpcFunction = function (ctx, logger, nk, payload): string {
    logger.info(`[try_join_or_create] RPC called by userId: ${ctx.userId}`);
    
    let gameType = "tictactoe"; 
    let isBotMatch = true;

    if (payload) {
        logger.debug(`[try_join_or_create] Parsing payload: ${payload}`);
        try {
            const input = JSON.parse(payload);
            if (input.gameType) gameType = input.gameType;
            if (input.isBotMatch !== undefined) isBotMatch = input.isBotMatch;
            logger.debug(`[try_join_or_create] Parsed payload - gameType: ${gameType}, isBotMatch: ${isBotMatch}`);
        } catch (error) {
            logger.warn(`[try_join_or_create] Failed to parse payload, using defaults. Error: ${(error as Error).message}`);
        }
    } else {
        logger.debug(`[try_join_or_create] No payload provided. Using defaults - gameType: ${gameType}, isBotMatch: ${isBotMatch}`);
    }

    // 1. If it's a Bot Match, bypass matchmaking entirely.
    if (isBotMatch) {
        logger.info(`[try_join_or_create] Creating NEW private ${gameType} match for Bot play.`);
        const newMatchId = nk.matchCreate(gameType, { isBotMatch: true, gameType: gameType });
        logger.debug(`[try_join_or_create] Bot match created with ID: ${newMatchId}`);
        return JSON.stringify({ matchId: newMatchId });
    }

    // 2. If it's a Human match, search for open matches
    logger.debug(`[try_join_or_create] Searching for open human matches for gameType: ${gameType}`);
    const limit = 5;
    const isAuthoritative = true;
    const label = gameType; // Search ONLY for this game type
    const minSize = 1; 
    const maxSize = 1; // Looking for rooms with exactly 1 person waiting

    const matches = nk.matchList(limit, isAuthoritative, label, minSize, maxSize);
    logger.debug(`[try_join_or_create] Matchmaker found ${matches.length} potential matches.`);

    if (matches.length > 0) {
        logger.info(`[try_join_or_create] Found open ${gameType} match: ${matches[0].matchId}`);
        return JSON.stringify({ matchId: matches[0].matchId });
    }

    // No human found? Create an open match that is waiting for a second human
    logger.info(`[try_join_or_create] No open human matches found. Creating new open ${gameType} match. Waiting for human.`);
    const newMatchId = nk.matchCreate(gameType, { isBotMatch: false, gameType: gameType });
    logger.debug(`[try_join_or_create] Open match created with ID: ${newMatchId}`);
    
    return JSON.stringify({ matchId: newMatchId });
}

// =======================================================================
// PART 2: SHARED MATCH HANDLERS (The "Rulebook Hub")
// =======================================================================

const matchInit: nkruntime.MatchInitFunction = (ctx, logger, nk, params) => {
    logger.debug(`[matchInit] Initializing match with params: ${JSON.stringify(params)}`);
    
    const gameType = params?.gameType || "tictactoe";
    const isBotMatch = params?.isBotMatch || false;
    
    const boardSize = 9;
    const maxPlayers = 2;

    const state: GameState = {
        gameType: gameType,
        board: Array(boardSize).fill(0),
        marks: {},
        nextTurn: "X",
        isBotMatch: isBotMatch,
        botUserId: `ai-bot-${gameType}`,
        maxPlayers: maxPlayers
    };
    
    // Hide bot matches from the matchmaking pool!
    const matchLabel = isBotMatch ? "" : gameType;
    
    logger.info(`[matchInit] Match initialized. GameType: ${gameType}, isBotMatch: ${isBotMatch}, Label: '${matchLabel}'`);
    logger.debug(`[matchInit] Initial state: ${JSON.stringify(state)}`);

    return { state, tickRate: 1, label: matchLabel };
};

const matchJoinAttempt: nkruntime.MatchJoinAttemptFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, presence, metadata) => {
    logger.debug(`[matchJoinAttempt] Tick: ${tick}. User ${presence.userId} attempting to join.`);
    logger.debug(`[matchJoinAttempt] Presence info: ${JSON.stringify(presence)}, Metadata: ${JSON.stringify(metadata)}`);
    
    const playerCount = Object.keys(state.marks).length;
    const accept = playerCount < state.maxPlayers;
    
    logger.info(`[matchJoinAttempt] Current players: ${playerCount}/${state.maxPlayers}. Accept join: ${accept}`);
    
    return { state, accept }; 
};

const matchJoin: nkruntime.MatchJoinFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, presences) => {
    logger.debug(`[matchJoin] Tick: ${tick}. Processing ${presences.length} new presence(s).`);

    presences.forEach(p => {
        if (!state.marks[p.userId]) {
            state.marks[p.userId] = Object.keys(state.marks).length === 0 ? "X" : "O";
            logger.info(`[matchJoin] User ${p.userId} joined ${state.gameType} and was assigned mark: ${state.marks[p.userId]}`);
        } else {
            logger.debug(`[matchJoin] User ${p.userId} already has a mark: ${state.marks[p.userId]}`);
        }
    });

    if (state.isBotMatch && Object.keys(state.marks).length === 1) {
        logger.debug(`[matchJoin] Bot match detected and host has joined. Assigning bot.`);
        state.marks[state.botUserId] = "O";
        logger.info(`[matchJoin] ${state.gameType} Bot assigned to player O (Bot ID: ${state.botUserId})`);
    }

    logger.debug(`[matchJoin] Updated match state marks: ${JSON.stringify(state.marks)}`);
    return { state };
};

const matchLoop: nkruntime.MatchLoopFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, messages) => {
    
    if (messages.length > 0) {
        logger.debug(`[matchLoop] Tick: ${tick}. Processing ${messages.length} incoming message(s).`);
    }

    // 1. Process Human Messages
    for (const message of messages) {
        logger.debug(`[matchLoop] Received message opCode: ${message.opCode} from user: ${message.sender.userId}`);
        
        if (message.opCode === 1) { 
            try {
                const moveString = nk.binaryToString(message.data);
                logger.debug(`[matchLoop] Decoding move data: ${moveString}`);
                
                const moveData = JSON.parse(moveString);
                const playerMark = state.marks[message.sender.userId];

                logger.debug(`[matchLoop] User ${message.sender.userId} (Mark ${playerMark}) attempting move at position ${moveData.position}. Current turn: ${state.nextTurn}`);

                if (playerMark === state.nextTurn) {
                    if (state.board[moveData.position] === 0) {
                        logger.info(`[matchLoop] Valid move by ${playerMark} at position ${moveData.position}.`);
                        state.board[moveData.position] = playerMark;
                        state.nextTurn = (state.nextTurn === "X") ? "O" : "X";
                        
                        logger.debug(`[matchLoop] Broadcasting new state. Next turn is: ${state.nextTurn}`);
                        dispatcher.broadcastMessage(1, JSON.stringify(state));
                    } else {
                        logger.warn(`[matchLoop] Invalid move: Position ${moveData.position} is already taken.`);
                    }
                } else {
                    logger.warn(`[matchLoop] Invalid move: It is not player ${playerMark}'s turn.`);
                }
            } catch (error) {
                logger.error(`[matchLoop] Error processing message opCode 1: ${(error as Error).message}`);
            }
        }
    }

    // 2. Process Bot Logic
    if (state.nextTurn === "O" && state.marks[state.botUserId] === "O") {
        logger.debug(`[matchLoop] Tick: ${tick}. It's the Bot's turn.`);
        
        const emptyIndices: number[] = [];
        for (let i = 0; i < state.board.length; i++) {
            if (state.board[i] === 0) emptyIndices.push(i);
        }

        if (emptyIndices.length > 0) {
            // Pick a random available spot for Tic-Tac-Toe
            const botChoice = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
            logger.info(`[matchLoop] Bot chose position ${botChoice} from available spots: [${emptyIndices.join(',')}]`);

            state.board[botChoice] = "O";
            state.nextTurn = "X";
            
            logger.debug(`[matchLoop] Broadcasting new state after bot move. Next turn is: ${state.nextTurn}`);
            dispatcher.broadcastMessage(1, JSON.stringify(state));
        } else {
            logger.debug(`[matchLoop] Bot skipped turn: no empty indices available.`);
        }
    }

    return { state };
};

const matchLeave: nkruntime.MatchLeaveFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, presences) => {
    logger.info(`[matchLeave] Tick: ${tick}. Processing ${presences.length} leaving presence(s).`);
    
    presences.forEach(p => {
        const mark = state.marks[p.userId];
        logger.info(`[matchLeave] User left: ${p.userId} (was playing as ${mark}). Cleaning up state.`);
        delete state.marks[p.userId]; 
    });
    
    // --- NEW LOGIC: Kill the match if empty ---
    // Count remaining real humans (ignore the bot)
    const remainingHumans = Object.keys(state.marks).filter(id => id !== state.botUserId).length;

    if (remainingHumans === 0) {
        logger.info(`[matchLeave] No human players remain. Terminating match instance.`);
        return null; // Returning null destroys the match!
    }
    
    return { state };
};

const matchTerminate: nkruntime.MatchTerminateFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, graceSeconds) => {
    logger.info(`[matchTerminate] Match is terminating. Grace seconds: ${graceSeconds}`);
    logger.debug(`[matchTerminate] Final state before termination: ${JSON.stringify(state)}`);
    return { state };
};

const matchSignal: nkruntime.MatchSignalFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, data) => {
    logger.debug(`[matchSignal] Received signal at tick ${tick} with data: ${data}`);
    return { state, data };
};

// =======================================================================
// PART 3: MODULE REGISTRATION
// =======================================================================

function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer) {
    logger.info("[InitModule] Initializing server modules...");

    logger.debug("[InitModule] Registering RPC: hello_world");
    initializer.registerRpc("hello_world", helloWorld);
    
    logger.debug("[InitModule] Registering RPC: try_join_or_create");
    initializer.registerRpc("try_join_or_create", try_join_or_create);

    logger.debug("[InitModule] Registering Match type: tictactoe");
    
    // THE FIX: Explicitly define the key-value pairs so the bundler doesn't mangle them
    initializer.registerMatch("tictactoe", {
        matchInit: matchInit,
        matchJoinAttempt: matchJoinAttempt,
        matchJoin: matchJoin,
        matchLeave: matchLeave,
        matchLoop: matchLoop,
        matchTerminate: matchTerminate,
        matchSignal: matchSignal
    });

    logger.info("[InitModule] Game Engine Loaded Successfully! Supported: TicTacToe");
}

!InitModule && InitModule.bind(null);