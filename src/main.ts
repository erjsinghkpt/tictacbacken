// src/main.ts

// Define a unified state interface for your games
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
    logger.info("Hello World RPC was called!");
    return JSON.stringify({ message: "Multi-Game Server says Hello!", userId: ctx.userId });
}

/**
 * Logic:
 * 1. Parse the requested game type from the payload.
 * 2. Look for an open match of that specific game type.
 * 3. If none found, create a NEW match using that game engine.
 */
const try_join_or_create: nkruntime.RpcFunction = function (ctx, logger, nk, payload): string {
    let gameType = "tictactoe"; // Default fallback
    let isBotMatch = true;

    if (payload) {
        try {
            const input = JSON.parse(payload);
            if (input.gameType) gameType = input.gameType;
            if (input.isBotMatch !== undefined) isBotMatch = input.isBotMatch;
        } catch (error) {
            logger.warn("Failed to parse payload, using defaults.");
        }
    }

    const limit = 5;
    const isAuthoritative = true;
    const label = gameType; // Search ONLY for this game type
    const minSize = 1; 
    const maxSize = 1; // Looking for rooms with exactly 1 person waiting

    const matches = nk.matchList(limit, isAuthoritative, label, minSize, maxSize);

    if (matches.length > 0) {
        logger.info(`Found open ${gameType} match: ${matches[0].matchId}`);
        return JSON.stringify({ matchId: matches[0].matchId });
    }

    // Create a match using the specific game module name
    logger.info(`Creating new ${gameType} match. Bot enabled: ${isBotMatch}`);
    const newMatchId = nk.matchCreate(gameType, { isBotMatch: isBotMatch, gameType: gameType });
    
    return JSON.stringify({ matchId: newMatchId });
}

// =======================================================================
// PART 2: SHARED MATCH HANDLERS (The "Rulebook Hub")
// =======================================================================

const matchInit: nkruntime.MatchInitFunction = (ctx, logger, nk, params) => {
    const gameType = params?.gameType || "tictactoe";
    logger.info("Match Initialized. Game: %s, Bot Mode: %s", gameType, params?.isBotMatch);
    
    // Dynamic Game Configurations
    let boardSize = 9;
    let maxPlayers = 2;

    if (gameType === "connect4") {
        boardSize = 42; // 7x6 board
    }

    const state: GameState = {
        gameType: gameType,
        board: Array(boardSize).fill(0),
        marks: {},
        nextTurn: "X",
        isBotMatch: params?.isBotMatch || false,
        botUserId: `ai-bot-${gameType}`,
        maxPlayers: maxPlayers
    };
    
    return { state, tickRate: 1, label: gameType };
};

const matchJoinAttempt: nkruntime.MatchJoinAttemptFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, presence, metadata) => {
    const playerCount = Object.keys(state.marks).length;
    return { state, accept: playerCount < state.maxPlayers }; 
};

const matchJoin: nkruntime.MatchJoinFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, presences) => {
    presences.forEach(p => {
        if (!state.marks[p.userId]) {
            state.marks[p.userId] = Object.keys(state.marks).length === 0 ? "X" : "O";
            logger.info("User %s joined %s as %s", p.userId, state.gameType, state.marks[p.userId]);
        }
    });

    // Bot Assignment
    if (state.isBotMatch && Object.keys(state.marks).length === 1) {
        state.marks[state.botUserId] = "O";
        logger.info("%s Bot assigned to player O", state.gameType);
    }

    return { state };
};

const matchLoop: nkruntime.MatchLoopFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, messages) => {
    
    // 1. Process Human Messages
    for (const message of messages) {
        if (message.opCode === 1) { // 1 = "Make Move"
            const moveData = JSON.parse(nk.binaryToString(message.data));
            const playerMark = state.marks[message.sender.userId];

            // Generic Validation: Is it their turn? Is the spot empty?
            // Note: For real Connect4, you'd add "gravity" logic here to drop the piece to the lowest row.
            if (playerMark === state.nextTurn && state.board[moveData.position] === 0) {
                state.board[moveData.position] = playerMark;
                state.nextTurn = (state.nextTurn === "X") ? "O" : "X";
                
                dispatcher.broadcastMessage(1, JSON.stringify(state));
            }
        }
    }

    // 2. Process Bot Logic
    if (state.nextTurn === "O" && state.marks[state.botUserId] === "O") {
        
        // Find all empty spots
        const emptyIndices: number[] = [];
        for (let i = 0; i < state.board.length; i++) {
            if (state.board[i] === 0) emptyIndices.push(i);
        }

        if (emptyIndices.length > 0) {
            let botChoice = 0;

            // Strategy switches based on the game
            if (state.gameType === "tictactoe") {
                // Random move for TicTacToe
                botChoice = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
            } else if (state.gameType === "connect4") {
                // Very basic Connect4 logic: Just pick a random valid slot for demonstration
                // Real logic would calculate columns and lowest available rows
                botChoice = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
            }

            state.board[botChoice] = "O";
            state.nextTurn = "X";
            
            logger.info("Bot moved to position %d in %s", botChoice, state.gameType);
            dispatcher.broadcastMessage(1, JSON.stringify(state));
        }
    }

    return { state };
};

const matchLeave: nkruntime.MatchLeaveFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, presences) => {
    presences.forEach(p => logger.info("Player %s left", p.userId));
    // Optional: Add logic to end game if someone leaves early
    return { state };
};

const matchTerminate: nkruntime.MatchTerminateFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, graceSeconds) => {
    return { state };
};

const matchSignal: nkruntime.MatchSignalFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, data) => {
    return { state, data };
};

// =======================================================================
// PART 3: MODULE REGISTRATION
// =======================================================================

function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer) {
    // Register RPCs
    initializer.registerRpc("hello_world", helloWorld);
    initializer.registerRpc("try_join_or_create", try_join_or_create);

    // Group handlers to avoid repetition
    const genericGameEngine = {
        matchInit, 
        matchJoinAttempt, 
        matchJoin, 
        matchLeave, 
        matchLoop, 
        matchTerminate,
        matchSignal 
    };

    // Register Supported Games
    initializer.registerMatch("tictactoe", genericGameEngine);
    initializer.registerMatch("connect4", genericGameEngine);
    // Add more here: initializer.registerMatch("chess", genericGameEngine);

    logger.info("Multi-Game Engine Loaded Successfully! Supported: TicTacToe, Connect4");
}

// Keep InitModule for Rollup/Webpack builds
!InitModule && InitModule.bind(null);