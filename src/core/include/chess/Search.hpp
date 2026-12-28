#pragma once

#include "chess/MoveGenerator.hpp"
#include "chess/Rules.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <optional>

namespace chess::search {

constexpr int kMate = 30000;
constexpr int kInfinity = 32000;

inline int value(const chess::Position& pos)
{
    constexpr std::array<int, 7> prices{0, 100, 320, 330, 500, 900, 0};
    int score = 0;
    for (int i = 0; i < chess::kSquareCount; ++i) {
        const auto piece = pos.board.pieceAt(static_cast<chess::Square>(i));
        if (piece.isEmpty()) {
            continue;
        }
        const int centre = 14 - std::abs(2 * (i % 8) - 7) - std::abs(2 * (i / 8) - 7);
        const int bonus = piece.type == chess::PieceType::King ? -centre : centre;
        const int points = prices[static_cast<std::size_t>(piece.type)] + bonus;
        score += piece.color == pos.sideToMove ? points : -points;
    }
    return score;
}

template<typename Cancelled>
int evaluate(
    const chess::Position& pos, int depth, int extra, int alpha, int beta, const Cancelled& cancelled)
{
    const auto moves = chess::generateLegalMoves(pos);
    if (moves.empty()) {
        return chess::isInCheck(pos) ? -kMate - depth - extra : 0;
    }
    if (pos.halfmoveClock >= 100 || chess::hasInsufficientMaterial(pos)) {
        return 0;
    }
    // A search ending halfway through an exchange can report a free piece
    // that is immediately recaptured. Extend tactical lines during review.
    bool tacticalOnly = false;
    if (depth == 0) {
        if (extra == 0)
            return value(pos);
        tacticalOnly = !chess::isInCheck(pos);
        if (tacticalOnly) {
            alpha = std::max(alpha, value(pos));
            if (alpha >= beta)
                return alpha;
        }
        --extra;
    } else {
        --depth;
    }
    for (const auto& move : moves) {
        if (cancelled()) {
            return 0;
        }
        if (tacticalOnly && move.kind != chess::MoveKind::Capture && move.kind != chess::MoveKind::EnPassant
            && move.promotion == chess::PieceType::None)
            continue;
        const auto next = chess::applyMove(pos, move);
        alpha = std::max(alpha, -evaluate(next, depth, extra, -beta, -alpha, cancelled));
        if (alpha >= beta) {
            break;
        }
    }
    return alpha;
}

struct Choice {
    Move move;
    int score = 0;
    int loss = 0;
};

template<typename Cancelled, typename Random>
Choice choose(const chess::Position& pos, int level, Random random, const Cancelled& cancelled,
    std::optional<chess::Move> compare = {}, bool playedDraw = false)
{
    const auto moves = chess::generateLegalMoves(pos);
    constexpr std::array<int, 4> noise{350, 65, 15, 4};
    level = std::clamp(level, 0, 3);
    const auto index = static_cast<std::size_t>(level);
    const int depth = std::max(0, level - 1);
    int best = -kInfinity;
    int compared = -kInfinity;
    chess::Move choice;
    for (const auto& move : moves) {
        if (cancelled()) {
            return {};
        }
        const auto next = chess::applyMove(pos, move);
        // Score the recorded move exactly. Other review candidates only
        // need an exact score if they improve on the best one so far.
        const int beta = compare && compare != move ? -best : kInfinity;
        int score = playedDraw && compare == move
            ? 0
            : -evaluate(next, depth, compare ? 3 : 0, -kInfinity, beta, cancelled);
        if (!compare)
            score += random(noise[index]);
        if (compare && *compare == move)
            compared = score;
        if (score > best) {
            best = score;
            choice = move;
        }
    }
    return {choice, best, compared == -kInfinity ? 0 : best - compared};
}

} // namespace chess::search
