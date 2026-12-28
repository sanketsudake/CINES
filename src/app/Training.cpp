#include "Training.hpp"

#include "BoardScene.hpp"
#include "BoardView.hpp"
#include "GameController.hpp"
#include "PromotionDialog.hpp"
#include "chess/San.hpp"

#include <QComboBox>
#include <QDialog>
#include <QFile>
#include <QJsonArray>
#include <QLabel>
#include <QMessageBox>
#include <QPushButton>
#include <QSettings>
#include <QShortcut>
#include <QSignalBlocker>
#include <QVBoxLayout>

namespace cines {

// Preserve the original order and FEN keys for players upgrading from v1.6.
static QList<Exercise> loadExercises()
{
    QList<Exercise> list;
    for (const auto& path :
        {QStringLiteral(":/practice/mates.tsv"), QStringLiteral(":/practice/tactics.tsv")}) {
        QFile input(path);
        if (input.open(QIODevice::ReadOnly)) {
            while (!input.atEnd()) {
                const auto fields = input.readLine().trimmed().split('\t');
                if (fields.size() == 5)
                    list.append(
                        Exercise{fields[3], fields[4], fields[0].toInt(), QString::fromLatin1(fields[1])});
            }
        }
    }
    return list;
}

const QList<Exercise>& exercises()
{
    static const auto list = loadExercises();
    return list;
}

int dailyExercise(QDate day)
{
    // The library is sorted by rating. A stride coprime to 1,200 (and
    // the original 30) mixes levels without repeating a puzzle early.
    return static_cast<int>((day.toJulianDay() * 397) % exercises().size());
}

int practiceStreak(const QSettings& settings, QDate today)
{
    const auto last = settings.value(QStringLiteral("training/lastDay")).toDate();
    return last.isValid() && last.daysTo(today) >= 0 && last.daysTo(today) <= 1
        ? settings.value(QStringLiteral("training/streak")).toInt()
        : 0;
}

void recordPractice(QSettings& settings, QDate day)
{
    const auto key = QStringLiteral("training/lastDay");
    if (settings.value(key).toDate() == day)
        return;
    const int streak = practiceStreak(settings, day) + 1;
    settings.setValue(key, day);
    settings.setValue(QStringLiteral("training/streak"), streak);
    settings.setValue(QStringLiteral("training/best"),
        qMax(streak, settings.value(QStringLiteral("training/best")).toInt()));
}

int practiceLevel(const QStringList& solved)
{
    int counts[2] = {};
    for (const auto& puzzle : exercises()) {
        if (puzzle.level() < 2 && solved.contains(QString::fromLatin1(puzzle.fen)))
            ++counts[puzzle.level()];
    }
    return counts[0] < 10 ? 0 : counts[1] < 10 ? 1 : 2;
}

Record statistics(const QList<QJsonObject>& games)
{
    Record record;
    for (const auto& entry : games) {
        if (entry.value(QStringLiteral("study")).toBool()
            || (entry.value(QStringLiteral("result")).toString().isEmpty()
                && !GameArchive::clockExpired(entry)))
            continue;
        // A pasted terminal position has no played moves. A timed game
        // can legitimately end before White moves.
        const bool timed = entry.value(QStringLiteral("seconds")).toInt() > 0;
        if (!timed && entry.value(QStringLiteral("finish")).toString().isEmpty()
            && entry.value(QStringLiteral("moves")).toArray().isEmpty())
            continue;
        const auto outcome = GameArchive::recordedOutcome(entry);
        if (outcome == chess::Outcome::Ongoing)
            continue;
        const int side = entry.value(QStringLiteral("computer")).toInt(-1);
        if (side < 0) {
            ++record.localGames;
            continue;
        }
        if (outcome == chess::Outcome::Draw)
            ++record.draws;
        else if (outcome == chess::Outcome::WhiteWins || outcome == chess::Outcome::BlackWins) {
            const bool computerWon
                = (side == static_cast<int>(chess::Color::White)) == (outcome == chess::Outcome::WhiteWins);
            if (computerWon)
                ++record.losses;
            else
                ++record.wins;
        }
    }
    return record;
}

namespace {

const auto kSolved = QStringLiteral("training/solved");

class Practice : public QDialog {
public:
    Practice(QWidget* parent, const Theme& theme)
        : QDialog(parent)
        , scene_(game_)
    {
        setWindowTitle(tr("Tactics"));
        resize(610, 740);
        scene_.setTheme(theme);
        scene_.setAnimationEnabled(false);
        auto* layout = new QVBoxLayout(this);
        view_ = new BoardView(game_, scene_, this);
        new QShortcut(QKeySequence(Qt::Key_F6), this, view_, &BoardView::focusBoard);
        view_->setToolTip(tr("Press F6 for keyboard play."));
        auto* top = new QHBoxLayout;
        auto* today = new QPushButton(tr("Today"), this);
        collection_.setObjectName(QStringLiteral("collection"));
        collection_.setSizeAdjustPolicy(QComboBox::AdjustToMinimumContentsLengthWithIcon);
        collection_.setMinimumContentsLength(23);
        top->addWidget(&collection_, 1);
        top->addWidget(today);
        layout->addLayout(top);
        auto* filters = new QHBoxLayout;
        levels_.addItems({tr("All levels"), tr("Beginner"), tr("Intermediate"), tr("Advanced")});
        themes_.addItem(tr("All themes"));
        for (const auto& puzzle : exercises())
            if (themes_.findText(puzzle.theme) < 0)
                themes_.addItem(puzzle.theme);
        filters->addWidget(&levels_, 1);
        filters->addWidget(&themes_, 1);
        auto* guided = new QPushButton(tr("Practise my level"), this);
        guided->setToolTip(tr("Solve ten puzzles at each level to progress. You can also choose any level."));
        filters->addWidget(guided);
        layout->addLayout(filters);
        layout->addWidget(view_, 1);
        layout->addWidget(&prompt_);
        prompt_.setAlignment(Qt::AlignCenter);
        auto* row = new QHBoxLayout;
        auto* reset = new QPushButton(tr("Retry"), this);
        auto* next = new QPushButton(tr("Next"), this);
        auto* clue = new QPushButton(tr("Hint"), this);
        row->addWidget(reset);
        row->addWidget(clue);
        row->addStretch();
        row->addWidget(&progress_);
        row->addWidget(next);
        layout->addLayout(row);

        connect(&game_, &GameController::positionChanged, &scene_, &BoardScene::rebuildPieces);
        connect(&game_, &GameController::selectionChanged, &scene_, &BoardScene::updateSelection);
        connect(&game_, &GameController::promotionRequested, this,
            [this](chess::Square, chess::Square, chess::Color side) {
                PromotionDialog dialog(side, scene_.renderer(), this);
                dialog.exec();
                game_.finishPromotion(dialog.chosenPiece());
            });
        connect(&game_, &GameController::positionChanged, this, &Practice::check);
        connect(
            today, &QPushButton::clicked, this, [this] { filter(0, dailyExercise(QDate::currentDate())); });
        connect(guided, &QPushButton::clicked, this,
            [this] { filter(practiceLevel(QSettings().value(kSolved).toStringList()) + 1, -1); });
        connect(next, &QPushButton::clicked, this, [this] {
            if (collection_.count())
                selectUnsolved((collection_.currentIndex() + 1) % collection_.count());
        });
        connect(reset, &QPushButton::clicked, this, &Practice::load);
        connect(clue, &QPushButton::clicked, this, [this] {
            const auto ply = static_cast<qsizetype>(game_.currentPly());
            if (ply < line_.size() && !solved_)
                prompt_.setText(tr("Try %1").arg(line_.at(ply)));
        });
        connect(&collection_, &QComboBox::currentIndexChanged, this, &Practice::load);
        for (auto* box : {&levels_, &themes_})
            connect(box, &QComboBox::currentIndexChanged, this, [this] { populate(-1); });
        filter(0, dailyExercise(QDate::currentDate()));
    }

private:
    void filter(int level, int desired)
    {
        const QSignalBlocker first(levels_);
        const QSignalBlocker second(themes_);
        levels_.setCurrentIndex(level);
        themes_.setCurrentIndex(0);
        populate(desired);
    }

    void populate(int desired)
    {
        const QSignalBlocker block(collection_);
        collection_.clear();
        for (int i = 0; i < exercises().size(); ++i) {
            const auto& puzzle = exercises().at(i);
            if ((levels_.currentIndex() && puzzle.level() + 1 != levels_.currentIndex())
                || (themes_.currentIndex() && puzzle.theme != themes_.currentText()))
                continue;
            collection_.addItem(
                tr("%1   ·   %2   ·   %3").arg(i + 1).arg(puzzle.theme, levels_.itemText(puzzle.level() + 1)),
                i);
        }
        if (desired >= 0) {
            collection_.setCurrentIndex(collection_.findData(desired));
            load();
        } else {
            selectUnsolved(0);
        }
    }

    void selectUnsolved(int start)
    {
        const auto solved = QSettings().value(kSolved).toStringList();
        const int count = collection_.count();
        int chosen = start;
        for (int n = 0; n < count; ++n) {
            const int index = (start + n) % count;
            if (!solved.contains(
                    QString::fromLatin1(exercises().at(collection_.itemData(index).toInt()).fen))) {
                chosen = index;
                break;
            }
        }
        const QSignalBlocker block(collection_);
        collection_.setCurrentIndex(chosen);
        load();
    }

    const Exercise& current() const { return exercises().at(collection_.currentData().toInt()); }

    void load()
    {
        if (collection_.currentIndex() < 0)
            return;
        const auto& exercise = current();
        solved_ = false;
        view_->setAttribute(Qt::WA_TransparentForMouseEvents, false);
        view_->clearMarks();
        line_ = QString::fromLatin1(exercise.solution).split(QChar(u' '));
        game_.setPositionFromFen(QString::fromLatin1(exercise.fen));
        scene_.setFlipped(game_.sideToMove() == chess::Color::Black);
        prompt_.setText(tr("%1   ·   %2   ·   Moves to find  %3")
                .arg(game_.statusText(), exercise.theme)
                .arg((line_.size() + 1) / 2));
        updateProgress();
    }

    void updateProgress()
    {
        const QSettings settings;
        progress_.setText(tr("%1 / %2 solved   ·   Streak  %3 d")
                .arg(settings.value(kSolved).toStringList().size())
                .arg(exercises().size())
                .arg(practiceStreak(settings, QDate::currentDate())));
    }

    void check()
    {
        const auto ply = static_cast<qsizetype>(game_.currentPly());
        if (ply % 2 == 0 || solved_)
            return;
        const bool mate = game_.game().terminalReason() == chess::TerminalReason::Checkmate;
        if (!mate && QString::fromStdString(game_.lastMove()->san) != line_.at(ply - 1)) {
            game_.undo();
            prompt_.setText(tr("Try again. Look for a different move."));
            return;
        }
        if (!mate && ply < line_.size()) {
            auto reply = game_.snapshot();
            if (reply.game.playSan(line_.at(ply).toStdString())) {
                game_.restore(reply);
                prompt_.setText(tr("Reply  %1   ·   Find your next move.").arg(line_.at(ply)));
            }
            return;
        }

        solved_ = true;
        view_->setAttribute(Qt::WA_TransparentForMouseEvents);
        const auto key = QString::fromLatin1(current().fen);
        QSettings settings;
        auto solved = settings.value(kSolved).toStringList();
        if (!solved.contains(key)) {
            solved.append(key);
            settings.setValue(kSolved, solved);
        }
        recordPractice(settings, QDate::currentDate());
        updateProgress();
        QStringList played;
        for (const auto& move : game_.history())
            played.append(QString::fromStdString(move.san));
        prompt_.setText((mate ? tr("Checkmate!   %1") : tr("Solved!   %1")).arg(played.join(QChar(u' '))));
    }

    BoardView* view_;
    QComboBox levels_;
    QComboBox themes_;
    bool solved_ = false;
    GameController game_;
    BoardScene scene_;
    QComboBox collection_;
    QLabel prompt_;
    QLabel progress_;
    QStringList line_;
};
} // namespace

void showTraining(QWidget* parent, const Theme& theme)
{
    Practice dialog(parent, theme);
    dialog.exec();
}

void showStatistics(QWidget* parent, const GameArchive& archive)
{
    const auto record = statistics(archive.entries());
    QMessageBox::information(parent, QObject::tr("Your statistics"),
        QObject::tr("Against the computer\n%1 wins   ·   %2 losses   ·   %3 draws\n\nLocal games completed   "
                    "%4\nPuzzles solved   %5 / %6\nStreak   %7 days   ·   Best   %8 days\n\nGame totals "
                    "cover your 50 most recent saves.")
            .arg(record.wins)
            .arg(record.losses)
            .arg(record.draws)
            .arg(record.localGames)
            .arg(QSettings().value(kSolved).toStringList().size())
            .arg(exercises().size())
            .arg(practiceStreak(QSettings(), QDate::currentDate()))
            .arg(QSettings().value(QStringLiteral("training/best")).toInt()));
}
} // namespace cines
