#include "NewGameDialog.hpp"
#include "PieceChoice.hpp"

#include <QComboBox>
#include <QDialog>
#include <QDialogButtonBox>
#include <QFileDialog>
#include <QFormLayout>
#include <QLabel>
#include <QPushButton>
#include <QSettings>
#include <QSlider>
#include <QSpinBox>

#include <array>

namespace cines {
MatchOptions computerDefaults()
{
    MatchOptions options;
    options.computer = chess::Color::Black;
    if (QSettings().value(QStringLiteral("engine/useStockfish"), true).toBool())
        options.stockfish = Engine::preferredStockfish();
    return options;
}

QString levelName(Level level)
{
    switch (level) {
    case Level::Beginner:
        return QObject::tr("Beginner");
    case Level::Casual:
        return QObject::tr("Casual");
    case Level::Intermediate:
        return QObject::tr("Intermediate");
    case Level::Advanced:
        return QObject::tr("Advanced");
    }
    return {};
}

std::optional<MatchOptions> chooseMatch(QWidget* parent, const MatchOptions& current)
{
    QDialog dialog(parent);
    dialog.setWindowTitle(QObject::tr("New game"));
    auto* form = new QFormLayout(&dialog);
    form->setContentsMargins(24, 20, 24, 20);
    form->setVerticalSpacing(12);
    dialog.setMinimumWidth(380);
    auto* mode = new QComboBox;
    mode->addItem(QObject::tr("Computer"), true);
    mode->addItem(QObject::tr("Two players"), false);
    mode->setCurrentIndex(mode->findData(current.computer.has_value()));
    form->addRow(QObject::tr("Opponent"), mode);
    auto* color = new PieceChoice(
        current.computer == chess::Color::White ? PieceChoice::Black : PieceChoice::White, true);
    form->addRow(QObject::tr("Play as"), color);
    auto* difficulty = new QWidget;
    auto* row = new QHBoxLayout(difficulty);
    row->setContentsMargins(0, 0, 0, 0);
    auto* strength = new QSlider(Qt::Horizontal);
    strength->setAccessibleName(QObject::tr("Difficulty"));
    strength->setRange(static_cast<int>(Level::Beginner), static_cast<int>(Level::Advanced));
    strength->setTickInterval(1);
    strength->setPageStep(1);
    strength->setTickPosition(QSlider::TicksBelow);
    strength->setMinimumWidth(138);
    auto* name = new QLabel;
    for (int i = strength->minimum(); i <= strength->maximum(); ++i)
        name->setMinimumWidth(qMax(
            name->minimumWidth(), name->fontMetrics().horizontalAdvance(levelName(static_cast<Level>(i)))));
    const auto showLevel = [strength, name](int value) {
        const auto text = levelName(static_cast<Level>(value));
        name->setText(text);
        strength->setAccessibleDescription(text);
    };
    strength->setValue(static_cast<int>(current.level));
    showLevel(strength->value());
    QObject::connect(strength, &QSlider::valueChanged, name, showLevel);
    row->addWidget(strength, 1);
    row->addWidget(name);
    form->addRow(QObject::tr("Difficulty"), difficulty);
    auto* engine = new QComboBox;
    engine->addItem(QObject::tr("Built-in"));
    const QString path = Engine::preferredStockfish();
    if (!path.isEmpty()) {
        engine->addItem(QStringLiteral("Stockfish"), path);
        engine->setCurrentIndex(current.computer && current.stockfish.isEmpty() ? 0 : 1);
        engine->setToolTip(path);
    }
    form->addRow(QObject::tr("Engine"), engine);
    auto* browse = new QPushButton(QObject::tr("Choose Stockfish executable…"));
    browse->setAutoDefault(false);
    form->addRow(QString(), browse);
    QObject::connect(browse, &QPushButton::clicked, &dialog, [&dialog, engine] {
        const auto selected
            = QFileDialog::getOpenFileName(&dialog, QObject::tr("Choose a trusted Stockfish executable"));
        if (!selected.isEmpty()) {
            if (engine->count() > 1)
                engine->removeItem(1);
            engine->addItem(QStringLiteral("Stockfish"), selected);
            engine->setToolTip(selected);
            engine->setCurrentIndex(1);
        }
    });
    auto toggle = [=] {
        const bool solo = mode->currentData().toBool();
        form->setRowVisible(color, solo);
        form->setRowVisible(difficulty, solo);
        form->setRowVisible(engine, solo);
        form->setRowVisible(browse, solo);
        form->parentWidget()->adjustSize();
    };
    QObject::connect(mode, &QComboBox::currentIndexChanged, &dialog, toggle);
    auto* clock = new QComboBox;
    constexpr std::array<int, 5> minutes{0, 1, 3, 5, 10};
    constexpr std::array<int, 5> increments{0, 0, 2, 0, 5};
    clock->addItems(
        {QObject::tr("Untimed"), QObject::tr("Bullet · 1 min"), QObject::tr("Blitz · 3 min + 2 s"),
            QObject::tr("Blitz · 5 min"), QObject::tr("Rapid · 10 min + 5 s")});
    const int custom = clock->count();
    clock->setObjectName(QStringLiteral("timeControl"));
    clock->addItem(QObject::tr("Custom"));
    clock->setCurrentIndex(custom);
    for (std::size_t i = 0; i < minutes.size(); ++i) {
        if (minutes[i] * 60 == current.seconds && increments[i] == current.increment)
            clock->setCurrentIndex(static_cast<int>(i));
    }
    form->addRow(QObject::tr("Time control"), clock);
    auto* base = new QSpinBox;
    base->setObjectName(QStringLiteral("clockMinutes"));
    base->setRange(0, 1440);
    base->setValue(current.seconds > 0 ? current.seconds / 60 : 15);
    auto* seconds = new QSpinBox;
    seconds->setObjectName(QStringLiteral("clockSeconds"));
    auto* increment = new QSpinBox;
    increment->setObjectName(QStringLiteral("clockIncrement"));
    increment->setRange(0, 3600);
    increment->setValue(current.increment);
    form->addRow(QObject::tr("Minutes per side"), base);
    form->addRow(QObject::tr("Extra seconds at start"), seconds);
    form->addRow(QObject::tr("Seconds per move"), increment);
    auto limits = [seconds](int value) { seconds->setRange(value == 0 ? 1 : 0, value == 1440 ? 0 : 59); };
    limits(base->value());
    seconds->setValue(current.seconds % 60);
    QObject::connect(base, &QSpinBox::valueChanged, &dialog, limits);
    auto toggleCustom = [=](int index) {
        form->setRowVisible(base, index == custom);
        form->setRowVisible(seconds, index == custom);
        form->setRowVisible(increment, index == custom);
        form->parentWidget()->adjustSize();
    };
    QObject::connect(clock, &QComboBox::currentIndexChanged, &dialog, toggleCustom);
    auto* buttons = new QDialogButtonBox(QDialogButtonBox::Ok | QDialogButtonBox::Cancel);
    buttons->button(QDialogButtonBox::Ok)->setText(QObject::tr("Start game"));
    form->addRow(buttons);
    QObject::connect(buttons, &QDialogButtonBox::accepted, &dialog, &QDialog::accept);
    QObject::connect(buttons, &QDialogButtonBox::rejected, &dialog, &QDialog::reject);
    toggleCustom(clock->currentIndex());
    toggle();
    if (dialog.exec() != QDialog::Accepted)
        return std::nullopt;
    MatchOptions options;
    const auto preset = static_cast<std::size_t>(clock->currentIndex());
    if (preset == minutes.size()) {
        options.seconds = base->value() * 60 + seconds->value();
        options.increment = increment->value();
    } else {
        options.seconds = 60 * minutes[preset];
        options.increment = increments[preset];
    }
    if (mode->currentData().toBool()) {
        options.computer = color->playAsWhite() ? chess::Color::Black : chess::Color::White;
        options.level = static_cast<Level>(strength->value());
        options.stockfish = engine->currentData().toString();
    }
    return options;
}
} // namespace cines
