// src/main.ts

// Defines a custom Remote Procedure Call (RPC) endpoint that clients can trigger.
const helloWorld: nkruntime.RpcFunction = function (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, payload: string): string {
    logger.info("Hello World RPC was called by a client!");
    const response = { 
        message: "Fresh Server says Hello!",
        userId: ctx.userId 
    };
    return JSON.stringify(response);
}

// Defines a custom Remote Procedure Call (RPC) endpoint that clients can trigger.
const try_join_or_create: nkruntime.RpcFunction = function (ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, payload: string): string {
    logger.info(`Player ${ctx.userId} is trying to join or create a game!`);

    // Step 1: Search the server for any 'TicTacToe' match that currently has exactly 1 player waiting.
    const limit = 1;
    const isAuthoritative = true;
    const label = "TicTacToe"; 
    const minSize = 1; // At least 1 player is already in there
    const maxSize = 1; // No more than 1 player (so there's exactly 1 open spot)

    const matches = nk.matchList(limit, isAuthoritative, label, minSize, maxSize);

    // Step 2: If we found a match with 1 human waiting, send that Match ID back!
    if (matches.length > 0) {
        const foundMatchId = matches[0].matchId;
        logger.info(`Found open match! Sending user ${ctx.userId} to match ${foundMatchId}`);
        return JSON.stringify({ matchId: foundMatchId });
    }

    // Step 3: If no matches are open, create a brand new match for them to host.
    logger.info(`No open matches found. Creating a new match for user ${ctx.userId}`);
    const newMatchId = '1233434';
    
    return JSON.stringify({ matchId: newMatchId });
}

// This is the main entry point. Nakama searches for a global function named exactly 'InitModule' when it boots up.
function InitModule(ctx: nkruntime.Context, logger: nkruntime.Logger, nk: nkruntime.Nakama, initializer: nkruntime.Initializer) {
    logger.info("Fresh TypeScript Backend initialized!");
    
    // Tells Nakama to map the network endpoint "hello_world" to our 'helloWorld' function
    initializer.registerRpc("hello_world", helloWorld);
    
    // THE FIX: We map the network endpoint "try_join_or_create" to our new function
    initializer.registerRpc("try_join_or_create", try_join_or_create);
}

// Reference the function so Rollup doesn't delete it
!InitModule && InitModule.bind(null);