#include "CapturedTray.hpp"

#include "GameController.hpp"
#include "NewGameDialog.hpp"
#include "PieceRenderer.hpp"

#include "chess/Captures.hpp"

#include <QPainter>
#include <QSvgRenderer>

#include <algorithm>

namespace cines {
namespace {

constexpr int kIconSize = 20;
constexpr int kIconOverlap = 6;
constexpr int kTrayHeight = 58;
constexpr int kLeadGap = 8;

} // namespace

CapturedTray::CapturedTray(
    GameController& controller, PieceRenderer& renderer, chess::Color side, QWidget* parent)
    : QWidget(parent)
    , controller_(controller)
    , renderer_(renderer)
    , side_(side)
{
    setMinimumHeight(kTrayHeight);
    recalculate();
}

QSize CapturedTray::sizeHint() const
{
    return {kIconSize * 8, kTrayHeight};
}

int CapturedTray::materialLead() const
{
    return lead_;
}

void CapturedTray::recalculate()
{
    const auto pieces = chess::capturedBy(controller_.game(), side_);
    captured_ = QList<chess::PieceType>(pieces.begin(), pieces.end());
    const int balance = chess::materialBalance(controller_.position().board);
    lead_ = std::max(0, side_ == chess::Color::White ? balance : -balance);
}

void CapturedTray::refresh()
{
    recalculate();
    update();
}

void CapturedTray::paintEvent(QPaintEvent* /*event*/)
{
    QPainter painter(this);
    painter.setRenderHint(QPainter::Antialiasing, true);
    painter.setRenderHint(QPainter::SmoothPixmapTransform, true);

    const chess::Color victim = chess::opposite(side_);
    const bool active = !controller_.isGameOver() && controller_.position().sideToMove == side_;
    QFont label = font();
    label.setBold(active);
    painter.setFont(label);
    painter.setPen(palette().color(QPalette::WindowText));
    const auto& match = controller_.options();
    const QString player = match.computer == side_
        ? tr("%1 · %2").arg(match.stockfish.isEmpty() ? tr("CPU") : tr("Stockfish"), levelName(match.level))
        : (side_ == chess::Color::White ? tr("White") : tr("Black"));
    painter.drawText(QRect(0, 0, width(), height() - kIconSize), Qt::AlignLeft | Qt::AlignVCenter, player);
    const bool timed = match.seconds > 0;
    if (active || timed) {
        if (active)
            painter.setPen(palette().color(QPalette::Link));
        if (timed) {
            label.setPointSizeF(label.pointSizeF() + 2);
            painter.setFont(label);
        }
        painter.drawText(QRect(0, 0, width(), height() - kIconSize), Qt::AlignRight | Qt::AlignVCenter,
            timed ? controller_.timeLeft(side_) : tr("To move"));
    }

    const int top = height() - kIconSize;
    const QString leadText = QStringLiteral("+%1").arg(lead_);
    const int reserved = lead_ > 0 ? painter.fontMetrics().horizontalAdvance(leadText) + kLeadGap : 0;
    const int step = std::min(kIconSize - kIconOverlap,
        (width() - reserved - kIconSize) / std::max(1, static_cast<int>(captured_.size()) - 1));
    // Give dark pieces a visible background on a dark desktop.
    if (!captured_.isEmpty() && victim == chess::Color::Black
        && palette().color(QPalette::Window).lightness() < 128) {
        painter.setPen(Qt::NoPen);
        painter.setBrush(QColor(171, 192, 203));
        painter.drawRoundedRect(
            QRect(0, top, kIconSize + step * (static_cast<int>(captured_.size()) - 1), kIconSize), 5, 5);
    }
    int x = 0;

    for (const chess::PieceType type : captured_) {
        QSvgRenderer* svg = renderer_.rendererFor(chess::Piece{type, victim});
        if (svg != nullptr) {
            svg->render(&painter, QRectF(x, top, kIconSize, kIconSize));
        }
        // Overlapping keeps a long row of pawns from pushing the panel wide.
        x += step;
    }

    if (lead_ <= 0) {
        return;
    }

    painter.setPen(palette().color(QPalette::WindowText));
    painter.drawText(QRect(0, top, width(), kIconSize), Qt::AlignRight | Qt::AlignVCenter, leadText);
}

} // namespace cines
