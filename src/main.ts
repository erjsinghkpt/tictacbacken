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
    return JSON.stringify({ message: "Game Server says Hello!", userId: ctx.userId });
}

const try_join_or_create: nkruntime.RpcFunction = function (ctx, logger, nk, payload): string {
    let gameType = "tictactoe"; 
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

    // 1. If it's a Bot Match, bypass matchmaking entirely.
    if (isBotMatch) {
        logger.info(`Creating NEW private ${gameType} match for Bot play.`);
        const newMatchId = nk.matchCreate(gameType, { isBotMatch: true, gameType: gameType });
        return JSON.stringify({ matchId: newMatchId });
    }

    // 2. If it's a Human match, search for open matches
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

    // No human found? Create an open match that is waiting for a second human
    logger.info(`Creating new open ${gameType} match. Waiting for human.`);
    const newMatchId = nk.matchCreate(gameType, { isBotMatch: false, gameType: gameType });
    
    return JSON.stringify({ matchId: newMatchId });
}

// =======================================================================
// PART 2: SHARED MATCH HANDLERS (The "Rulebook Hub")
// =======================================================================

const matchInit: nkruntime.MatchInitFunction = (ctx, logger, nk, params) => {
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
    
    return { state, tickRate: 1, label: matchLabel };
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

    if (state.isBotMatch && Object.keys(state.marks).length === 1) {
        state.marks[state.botUserId] = "O";
        logger.info("%s Bot assigned to player O", state.gameType);
    }

    return { state };
};

const matchLoop: nkruntime.MatchLoopFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, messages) => {
    
    // 1. Process Human Messages
    for (const message of messages) {
        if (message.opCode === 1) { 
            const moveData = JSON.parse(nk.binaryToString(message.data));
            const playerMark = state.marks[message.sender.userId];

            if (playerMark === state.nextTurn && state.board[moveData.position] === 0) {
                state.board[moveData.position] = playerMark;
                state.nextTurn = (state.nextTurn === "X") ? "O" : "X";
                
                dispatcher.broadcastMessage(1, JSON.stringify(state));
            }
        }
    }

    // 2. Process Bot Logic
    if (state.nextTurn === "O" && state.marks[state.botUserId] === "O") {
        
        const emptyIndices: number[] = [];
        for (let i = 0; i < state.board.length; i++) {
            if (state.board[i] === 0) emptyIndices.push(i);
        }

        if (emptyIndices.length > 0) {
            // Pick a random available spot for Tic-Tac-Toe
            const botChoice = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];

            state.board[botChoice] = "O";
            state.nextTurn = "X";
            
            dispatcher.broadcastMessage(1, JSON.stringify(state));
        }
    }

    return { state };
};

const matchLeave: nkruntime.MatchLeaveFunction = (ctx, logger, nk, dispatcher, tick, state: GameState, presences) => {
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
    initializer.registerRpc("hello_world", helloWorld);
    initializer.registerRpc("try_join_or_create", try_join_or_create);

    const genericGameEngine = {
        matchInit, matchJoinAttempt, matchJoin, matchLeave, matchLoop, matchTerminate, matchSignal 
    };

    // Register only Tic-Tac-Toe for now
    initializer.registerMatch("tictactoe", genericGameEngine);

    logger.info("Game Engine Loaded Successfully! Supported: TicTacToe");
}

!InitModule && InitModule.bind(null);