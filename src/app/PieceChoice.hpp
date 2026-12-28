#pragma once

#include <QButtonGroup>
#include <QHBoxLayout>
#include <QPushButton>
#include <QRandomGenerator>

namespace cines {

// Resolve Random only when the player confirms a new game.
class PieceChoice final : public QWidget {
public:
    enum Side { White, Black, Random };
    explicit PieceChoice(Side initial = White, bool allowRandom = false)
    {
        setAccessibleName(tr("Your pieces"));
        auto* row = new QHBoxLayout(this);
        row->setContentsMargins(0, 0, 0, 0);
        row->setSpacing(6);
        const auto add = [&](Side side, const QString& label) {
            auto* button = new QPushButton(label, this);
            button->setAutoDefault(false);
            button->setCheckable(true);
            button->setMinimumHeight(32);
            choices_.addButton(button, side);
            row->addWidget(button, 1);
        };
        add(White, tr("White"));
        add(Black, tr("Black"));
        if (allowRandom)
            add(Random, tr("Random"));
        choices_.button(initial == Random && !allowRandom ? White : initial)->setChecked(true);
        setFocusProxy(choices_.checkedButton());
    }

    bool playAsWhite() const
    {
        const auto choice = choices_.checkedId();
        return choice == Random ? QRandomGenerator::global()->bounded(2) == 0 : choice == White;
    }

private:
    QButtonGroup choices_;
};
} // namespace cines
