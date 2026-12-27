#include "chess/Captures.hpp"
#include "chess/Game.hpp"
#include "chess/Pgn.hpp"
#include "chess/Search.hpp"
#include <emscripten/emscripten.h>
#include <random>

// One instance per client or Worker isolate. Calls are synchronous.
// The JS adapter owns the move list and resets before switching games.
namespace {
chess::Game game;
std::string buffer;
const char* copy(std::string s)
{
    buffer = std::move(s);
    return buffer.c_str();
}
} // namespace
extern "C" {
EMSCRIPTEN_KEEPALIVE void resetGame()
{
    game.reset();
}
EMSCRIPTEN_KEEPALIVE int playMove(int from, int to, int promotion)
{
    if (from < 0 || to < 0 || from >= 64 || to >= 64 || promotion < 0 || promotion > 4 || game.isOver())
        return 0;
    std::string uci;
    for (int square : {from, to}) {
        uci += static_cast<char>('a' + square % 8);
        uci += static_cast<char>('1' + square / 8);
    }
    if (promotion)
        uci += " qrbn"[promotion];
    return game.playUci(uci);
}
EMSCRIPTEN_KEEPALIVE int goToPly(unsigned ply)
{
    return game.goToPly(ply);
}
EMSCRIPTEN_KEEPALIVE const char* positionFen()
{
    return copy(game.fen());
}
EMSCRIPTEN_KEEPALIVE const char* lastSan()
{
    return game.lastMove() ? game.lastMove()->san.c_str() : "";
}
EMSCRIPTEN_KEEPALIVE const char* capturedBy(int white)
{
    const auto player = white ? chess::Color::White : chess::Color::Black;
    buffer.clear();
    for (auto type : chess::capturedBy(game, player))
        buffer += chess::toChar(chess::Piece{type, chess::opposite(player)});
    return buffer.c_str();
}
EMSCRIPTEN_KEEPALIVE int materialBalance()
{
    return chess::materialBalance(game.position().board);
}
EMSCRIPTEN_KEEPALIVE const char* legalMoves()
{
    buffer.clear();
    if (!game.isOver())
        for (const auto& move : game.legalMoves()) {
            buffer += move.toUci();
            buffer += ' ';
        }
    return buffer.c_str();
}
EMSCRIPTEN_KEEPALIVE const char* computerMove(int level, unsigned seed)
{
    if (game.isOver())
        return "";
    std::minstd_rand rng(seed);
    auto choice = chess::search::choose(
        game.position(), level,
        [&rng](int limit) { return std::uniform_int_distribution<int>(0, limit - 1)(rng); },
        [] { return false; });
    return copy(choice.move.toUci());
}
EMSCRIPTEN_KEEPALIVE int check()
{
    return chess::isInCheck(game.position());
}
EMSCRIPTEN_KEEPALIVE int result()
{
    return static_cast<int>(game.outcome());
}
EMSCRIPTEN_KEEPALIVE int flagResult()
{
    return static_cast<int>(chess::outcomeFor(chess::timeoutReason(game.position()), game.sideToMove()));
}
EMSCRIPTEN_KEEPALIVE const char* exportGame(int result)
{
    chess::pgn::Tags tags;
    if (result >= 1 && result <= 3)
        tags.adjudication = static_cast<chess::Outcome>(result);
    return copy(chess::pgn::serialise(game, tags));
}
}
