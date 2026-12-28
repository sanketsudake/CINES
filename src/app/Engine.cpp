#include "Engine.hpp"

#include "chess/Fen.hpp"
#include "chess/San.hpp"
#include "chess/Search.hpp"

#include <QElapsedTimer>
#include <QFileInfo>
#include <QFutureWatcher>
#include <QProcess>
#include <QPromise>
#include <QRandomGenerator>
#include <QSettings>
#include <QStandardPaths>
#include <QtConcurrentRun>

#include <algorithm>
#include <array>
#include <cmath>
#include <utility>

namespace cines {
namespace {

template<typename Cancelled>
Suggestion localMove(const chess::Position& pos, Level level, const Cancelled& cancelled,
    std::optional<chess::Move> compare, bool playedDraw = false)
{
    const auto choice = chess::search::choose(
        pos, static_cast<int>(level), [](int limit) { return QRandomGenerator::global()->bounded(limit); },
        cancelled, compare, playedDraw);
    return {choice.move, false, choice.score, choice.loss};
}

// Run UCI on the worker thread. Limit both startup and search time so an
// invalid executable cannot leave the player waiting indefinitely.
std::optional<chess::Move> askStockfish(
    const chess::Game& game, const MatchOptions& options, const std::atomic_bool& cancelled)
{
    QProcess process;
    process.setStandardErrorFile(QProcess::nullDevice());
    process.start(options.stockfish, QStringList{});
    if (!process.waitForStarted(2000)) {
        return {};
    }
    process.write("uci\n");
    QElapsedTimer timer;
    timer.start();
    std::optional<chess::Move> answer;
    bool configured = false;
    bool searching = false;
    while (!cancelled && timer.elapsed() < 6000 && !answer && process.state() == QProcess::Running) {
        if (!process.canReadLine()) {
            process.waitForReadyRead(50);
            continue;
        }
        const auto line = process.readLine().trimmed();
        if (line == "uciok" && !configured) {
            constexpr std::array<int, 4> skill{0, 4, 10, 20};
            process.write("setoption name Skill Level value "
                + QByteArray::number(skill[static_cast<std::size_t>(options.level)]) + "\nisready\n");
            configured = true;
        } else if (line == "readyok" && configured && !searching) {
            QByteArray command
                = "position fen " + QByteArray::fromStdString(chess::fen::serialise(game.startPosition()));
            for (std::size_t i = 0; i < game.currentPly(); ++i) {
                command += i == 0 ? " moves " : " ";
                command += QByteArray::fromStdString(game.history()[i].move.toUci());
            }
            process.write(command + "\ngo movetime 500\n");
            searching = true;
        } else if (searching && line.startsWith("bestmove ")) {
            const auto parsed = chess::Move::fromUci(line.split(' ').at(1).toStdString());
            if (parsed) {
                answer = game.legalMoves().find(parsed->from, parsed->to, parsed->promotion);
            }
            break;
        }
    }
    process.write("quit\n");
    if (!process.waitForFinished(150)) {
        process.kill();
        process.waitForFinished(500);
    }
    return answer;
}
} // namespace

void Accuracy::add(int loss)
{
    ++moves_;
    total_ += 100.0 * std::exp(-static_cast<double>(loss) / 300.0);
}

std::optional<int> Accuracy::percent() const
{
    if (moves_ == 0)
        return std::nullopt;
    return static_cast<int>(std::lround(total_ / moves_));
}

QFuture<AnalysisMove> analyseGame(chess::Game game)
{
    // One worker and one snapshot for the whole line. Publish moves as they
    // finish so a long game is navigable while analysis is still running.
    return QtConcurrent::run([game = std::move(game)](QPromise<AnalysisMove>& promise) mutable {
        const auto cancelled = [&promise] { return promise.isCanceled(); };
        for (std::size_t i = 0; i < game.history().size() && !promise.isCanceled(); ++i) {
            game.goToPly(i);
            const auto& played = game.history()[i];
            const auto& before = game.position();
            const auto side = before.sideToMove;
            game.goToPly(i + 1);
            const bool draw = game.outcome() == chess::Outcome::Draw;
            const auto choice = localMove(before, Level::Advanced, cancelled, played.move, draw);
            if (cancelled())
                break;
            const auto best = choice.loss == 0 ? played.move : choice.move;
            const int score = choice.score - choice.loss;
            promise.addResult(AnalysisMove{side, before.fullmoveNumber, QString::fromStdString(played.san),
                QString::fromStdString(chess::san::toSan(before, best)), best,
                side == chess::Color::White ? score : -score, choice.loss});
        }
    });
}

QString Engine::installedStockfish()
{
    auto binary = QStandardPaths::findExecutable(QStringLiteral("stockfish"));
    if (binary.isEmpty()) {
        binary = QStandardPaths::findExecutable(QStringLiteral("stockfish"),
            {QStringLiteral("/opt/homebrew/bin"), QStringLiteral("/usr/local/bin"),
                QStringLiteral("/usr/games")});
    }
    return binary;
}

QString Engine::preferredStockfish()
{
    const auto path = QSettings().value(QStringLiteral("engine/stockfish")).toString();
    const QFileInfo file(path);
    if (file.isAbsolute() && file.isFile() && file.isExecutable())
        return path;
    return installedStockfish();
}

Engine::~Engine()
{
    cancel();
}

void Engine::cancel()
{
    if (request_) {
        *request_ = true;
        request_.reset();
    }
}

void Engine::search(const chess::Game& game, const MatchOptions& options, std::optional<chess::Move> compare)
{
    cancel();
    request_ = std::make_shared<std::atomic_bool>(false);
    const auto request = request_;
    auto* watcher = new QFutureWatcher<Suggestion>(this);
    connect(watcher, &QFutureWatcher<Suggestion>::finished, this, [this, watcher, request] {
        watcher->deleteLater();
        if (request == request_) {
            request_.reset();
            emit ready(watcher->result());
        }
    });
    watcher->setFuture(QtConcurrent::run([game, options, request, compare]() -> Suggestion {
        if (!compare && !options.stockfish.isEmpty() && !*request) {
            if (auto reply = askStockfish(game, options, *request)) {
                return {*reply, false};
            }
        }
        auto suggestion
            = localMove(game.position(), options.level, [&request] { return request->load(); }, compare);
        suggestion.usedFallback = !compare && !options.stockfish.isEmpty();
        return suggestion;
    }));
}
} // namespace cines
