// src/main.ts

interface GameState {
    gameType: string;
    board: any[];
    marks: { [key: string]: string };
    nextTurn: string;
    isBotMatch: boolean;
    botUserId: string;
    maxPlayers: number;
    winner: string | null; // "X", "O", or "draw"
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

const checkWinner = (board: any[]): string | null => {
    const wins = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8], // Rows
        [0, 3, 6], [1, 4, 7], [2, 5, 8], // Cols
        [0, 4, 8], [2, 4, 6]             // Diagonals
    ];

    for (const [a, b, c] of wins) {
        if (board[a] !== 0 && board[a] === board[b] && board[a] === board[c]) {
            return board[a]; // Returns "X" or "O"
        }
    }

    if (board.every(cell => cell !== 0)) return "draw";
    return null;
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
    // If the game is already over, ignore moves
    if (state.winner) return { state };

    // 1. Process Human Messages
    for (const message of messages) {
        if (message.opCode === 1) { 
            const moveData = JSON.parse(nk.binaryToString(message.data));
            const playerMark = state.marks[message.sender.userId];

            if (playerMark === state.nextTurn && state.board[moveData.position] === 0) {
                state.board[moveData.position] = playerMark;
                
                // CHECK FOR WINNER
                state.winner = checkWinner(state.board);
                
                if (!state.winner) {
                    state.nextTurn = (state.nextTurn === "X") ? "O" : "X";
                }

                dispatcher.broadcastMessage(1, JSON.stringify(state));
            }
        }
    }

    // 2. Process Bot Logic
    if (!state.winner && state.nextTurn === "O" && state.marks[state.botUserId] === "O") {
        const emptyIndices = state.board.map((v, i) => v === 0 ? i : -1).filter(v => v !== -1);

        if (emptyIndices.length > 0) {
            const botChoice = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
            state.board[botChoice] = "O";
            
            // CHECK FOR WINNER
            state.winner = checkWinner(state.board);

            if (!state.winner) {
                state.nextTurn = "X";
            }
            
            dispatcher.broadcastMessage(1, JSON.stringify(state));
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
    logger.debug(`[matchSignal] Received signal: ${data}`);

    try {
        const signal = JSON.parse(data);
        if (signal.type === "reset") {
            logger.info(`[matchSignal] Resetting game state for match.`);
            
            // Reset the logic
            state.board = Array(9).fill(0);
            state.nextTurn = "X";
            state.winner = null;

            // Broadcast the fresh state to all players
            dispatcher.broadcastMessage(1, JSON.stringify(state));
            
            return { state, data: JSON.stringify({ status: "success" }) };
        }
    } catch (e) {
        logger.error(`[matchSignal] Failed to parse signal data: ${data}`);
    }

    return { state, data };
};

const resetMatchRpc: nkruntime.RpcFunction = function (ctx, logger, nk, payload) {
    if (!payload) throw new Error("Match ID required");
    const { matchId } = JSON.parse(payload);

    // Sends a signal to the running match instance
    const response = nk.matchSignal(matchId, JSON.stringify({ type: "reset" }));
    return response || JSON.stringify({ status: "ok" });
}

// =======================================================================
// PART 3: MODULE REGISTRATION
// =======================================================================

function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer) {
    logger.info("[InitModule] Initializing server modules...");

    logger.debug("[InitModule] Registering RPC: hello_world");
    initializer.registerRpc("hello_world", helloWorld);
    
    logger.debug("[InitModule] Registering RPC: try_join_or_create");
    initializer.registerRpc("try_join_or_create", try_join_or_create);

    initializer.registerRpc("reset_match", resetMatchRpc);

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