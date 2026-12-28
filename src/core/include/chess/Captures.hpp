#pragma once

#include "chess/Game.hpp"
#include <array>
#include <vector>

namespace chess {

// Only played captures count. Starting positions can lack pieces, a pawn
// can promote, and moves past the current ply may have been undone.
inline std::vector<PieceType> capturedBy(const Game& game, Color player)
{
    Material taken;
    for (std::size_t ply = 0; ply < game.currentPly(); ++ply) {
        const auto piece = game.history()[ply].captured;
        if (!piece.isEmpty() && piece.color == opposite(player))
            ++taken.counts[static_cast<std::size_t>(piece.type)];
    }

    constexpr std::array order{
        PieceType::Queen, PieceType::Rook, PieceType::Bishop, PieceType::Knight, PieceType::Pawn};
    std::vector<PieceType> pieces;
    for (const auto type : order)
        pieces.insert(pieces.end(), static_cast<std::size_t>(taken.of(type)), type);
    return pieces;
}

// Material advantage from White's perspective, including promotions.
inline int materialBalance(const Board& board)
{
    const auto points = [](const Material& pieces) {
        return pieces.of(PieceType::Pawn) + 3 * pieces.minors() + 5 * pieces.of(PieceType::Rook)
            + 9 * pieces.of(PieceType::Queen);
    };
    return points(countMaterial(board, Color::White)) - points(countMaterial(board, Color::Black));
}
} // namespace chess
